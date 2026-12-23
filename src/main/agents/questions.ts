import { randomUUID } from "node:crypto";
import type { AskUserResult, QuestionPrompt, QuestionReply } from "../../shared/questions.js";

/** A question error meant to be shown to the asking agent and user. It never carries an answer. */
export class QuestionError extends Error {
  override name = "QuestionError";
}

export interface QuestionAgent {
  readonly id: string;
  readonly nickname: string;
  readonly slot: number;
  readonly verified?: boolean;
}

export interface AskQuestionRequest {
  readonly question?: string;
  readonly questionId?: string;
  readonly choices?: readonly string[];
  readonly allowText?: boolean;
  readonly secret?: boolean;
  readonly serial?: string;
  readonly deviceName?: string;
  readonly timeoutMs: number;
}

export interface QuestionBoardDeps {
  readonly show: (prompt: QuestionPrompt) => void;
  readonly hide: (id: string) => void;
  readonly newId?: () => string;
}

/** The internal result handed to the hub: the agent's answer plus whether the question was secret. */
export interface QuestionOutcome {
  readonly result: AskUserResult;
  readonly secret: boolean;
}

interface Waiter {
  readonly resolve: (outcome: QuestionOutcome) => void;
  readonly reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

interface StoredQuestion {
  readonly prompt: QuestionPrompt;
  readonly ownerId: string;
  readonly allowText: boolean;
  status: "open" | "done";
  result?: AskUserResult;
  readonly waiters: Set<Waiter>;
}

const MAX_OPEN_QUESTIONS = 5;
const PAUSED_MESSAGE = "The user paused all agents in Ghosthands. Wait until they resume.";
const SESSION_ENDED_MESSAGE = "The agent session ended before the question was answered.";

/**
 * The open ask_user questions and the calls waiting for their answers. One open question
 * per agent session, at most five open in total. A call waits at most its timeout and gets
 * "pending" while the question stays open; calling again with the id continues waiting.
 */
export class QuestionBoard {
  private readonly questions = new Map<string, StoredQuestion>();
  private readonly newId: () => string;

  constructor(private readonly deps: QuestionBoardDeps) {
    this.newId = deps.newId ?? randomUUID;
  }

  /** The questions the user can see now, in the order they were asked. */
  list(): QuestionPrompt[] {
    return [...this.questions.values()]
      .filter((question) => question.status === "open")
      .map((question) => question.prompt);
  }

  get openCount(): number {
    let count = 0;
    for (const question of this.questions.values()) if (question.status === "open") count++;
    return count;
  }

  async ask(agent: QuestionAgent, request: AskQuestionRequest): Promise<QuestionOutcome> {
    if (request.questionId !== undefined) {
      return this.continueQuestion(agent, request.questionId, request.timeoutMs);
    }
    const question = request.question;
    if (question === undefined) {
      throw new QuestionError("Give a question of 1 to 500 characters, or a question_id from an earlier ask_user call.");
    }
    const existing = [...this.questions.values()].find(
      (candidate) => candidate.ownerId === agent.id && candidate.status === "open",
    );
    if (existing !== undefined) {
      throw new QuestionError(
        `You already have an open question (${existing.prompt.id}). Call ask_user again with that question_id to keep waiting, or ask the user to decline it.`,
      );
    }
    if (this.openCount >= MAX_OPEN_QUESTIONS) {
      throw new QuestionError(
        `There are already ${MAX_OPEN_QUESTIONS} open questions waiting for the user. Wait for the user to answer or decline one, then try again.`,
      );
    }
    for (const [id, candidate] of this.questions) {
      if (candidate.ownerId === agent.id && candidate.status === "done") this.questions.delete(id);
    }
    const id = this.newId();
    const hasChoices = request.choices !== undefined && request.choices.length > 0;
    // Without choices, text is the only way to answer, so it is always allowed.
    const allowText = !hasChoices || request.allowText === true;
    const prompt: QuestionPrompt = {
      id,
      agentName: agent.nickname,
      slot: agent.slot,
      ...(agent.verified === true ? { verified: true } : {}),
      ...(request.serial === undefined ? {} : { serial: request.serial }),
      ...(request.deviceName === undefined ? {} : { deviceName: request.deviceName }),
      question,
      ...(hasChoices ? { choices: [...(request.choices ?? [])] } : {}),
      allowText,
      secret: request.secret === true,
    };
    const stored: StoredQuestion = {
      prompt,
      ownerId: agent.id,
      allowText,
      status: "open",
      waiters: new Set(),
    };
    this.questions.set(id, stored);
    this.deps.show(prompt);
    return await this.wait(stored, request.timeoutMs);
  }

  /** Applies the user's answer or decline. Returns false when the question is no longer open or the reply does not fit. */
  answer(id: string, reply: QuestionReply): boolean {
    const question = this.questions.get(id);
    if (question === undefined || question.status !== "open") return false;
    let result: AskUserResult;
    switch (reply.kind) {
      case "decline":
        result = { status: "declined", question_id: id };
        break;
      case "choice": {
        const choices = question.prompt.choices;
        const choice = choices?.[reply.index];
        if (
          choices === undefined ||
          !Number.isInteger(reply.index) ||
          reply.index < 0 ||
          reply.index >= choices.length ||
          choice === undefined
        ) {
          return false;
        }
        result = { status: "answered", answer: choice, choice_index: reply.index, question_id: id };
        break;
      }
      case "text": {
        if (!question.allowText || reply.text.length === 0) return false;
        result = { status: "answered", answer: reply.text, question_id: id };
        break;
      }
    }
    this.settle(question, result);
    return true;
  }

  /** Removes every question owned by a session and rejects any call still waiting for one. */
  removeAgent(agentId: string): void {
    for (const [id, question] of this.questions) {
      if (question.ownerId !== agentId) continue;
      if (question.status === "open") {
        this.failWaiters(question, SESSION_ENDED_MESSAGE);
        this.deps.hide(id);
      }
      this.questions.delete(id);
    }
  }

  /** Ends current wait calls with the normal pause error while keeping every open question. */
  pauseWaiting(): void {
    for (const question of this.questions.values()) {
      if (question.status === "open") this.failWaiters(question, PAUSED_MESSAGE);
    }
  }

  /** Ends one agent's current question wait calls while keeping its open questions. */
  pauseAgent(agentId: string, message: string): void {
    for (const question of this.questions.values()) {
      if (question.status === "open" && question.ownerId === agentId) this.failWaiters(question, message);
    }
  }

  private async continueQuestion(
    agent: QuestionAgent,
    questionId: string,
    timeoutMs: number,
  ): Promise<QuestionOutcome> {
    const question = this.questions.get(questionId);
    if (question === undefined || question.ownerId !== agent.id) {
      throw new QuestionError(
        `No open question with id ${questionId} for you. Check the question_id from ask_user, or ask a new question.`,
      );
    }
    if (question.status === "done") {
      const result = question.result;
      const secret = question.prompt.secret;
      this.questions.delete(questionId);
      if (result === undefined) {
        throw new QuestionError(
          `No open question with id ${questionId} for you. Check the question_id from ask_user, or ask a new question.`,
        );
      }
      return { result, secret };
    }
    return await this.wait(question, timeoutMs);
  }

  private wait(question: StoredQuestion, timeoutMs: number): Promise<QuestionOutcome> {
    return new Promise<QuestionOutcome>((resolve, reject) => {
      const waiter: Waiter = { resolve, reject };
      waiter.timer = setTimeout(() => {
        question.waiters.delete(waiter);
        resolve({
          result: { status: "pending", question_id: question.prompt.id },
          secret: question.prompt.secret,
        });
      }, timeoutMs);
      question.waiters.add(waiter);
    });
  }

  private settle(question: StoredQuestion, result: AskUserResult): void {
    question.status = "done";
    question.result = result;
    const waiters = [...question.waiters];
    question.waiters.clear();
    for (const waiter of waiters) {
      if (waiter.timer !== undefined) clearTimeout(waiter.timer);
      waiter.resolve({ result, secret: question.prompt.secret });
    }
    this.deps.hide(question.prompt.id);
    if (waiters.length > 0) this.questions.delete(question.prompt.id);
  }

  private failWaiters(question: StoredQuestion, message: string): void {
    const waiters = [...question.waiters];
    question.waiters.clear();
    for (const waiter of waiters) {
      if (waiter.timer !== undefined) clearTimeout(waiter.timer);
      waiter.reject(new QuestionError(message));
    }
  }
}
