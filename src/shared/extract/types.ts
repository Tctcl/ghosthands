/** What the agent wants from a page in browser_read. */
export type ReadWhat = "text" | "product" | "links" | "list" | "find";

/** Limits and results shared by the page script, the browser driver and the MCP tool. */

export interface ExtractionCut {
  readonly count: number;
  readonly unit: "characters" | "links" | "rows" | "offers" | "matches";
}

/** One row of a list of search results, offers or used goods. */
export interface ExtractedListItem {
  readonly name: string;
  readonly address?: string | undefined;
  /** The rest of the row's visible text, without the name. */
  readonly text?: string | undefined;
  /** Sponsored or advertised row. */
  readonly ad?: boolean | undefined;
}

export interface ExtractedProduct {
  readonly name?: string | undefined;
  readonly brand?: string | undefined;
  readonly price?: string | undefined;
  readonly currency?: string | undefined;
  readonly condition?: string | undefined;
  readonly inStock?: boolean | undefined;
  readonly seller?: string | undefined;
  readonly rating?: string | undefined;
  readonly ratings?: string | undefined;
  /** From a similar-items list, not the page's own product. */
  readonly other?: boolean | undefined;
}

export interface ExtractedLink {
  readonly name: string;
  readonly address: string;
}

export interface ExtractedChallenge {
  readonly kind: "captcha" | "sign-in" | "blocked";
  readonly reason: string;
}

/** What the pure extraction function returns for one document. */
export interface ExtractedPage {
  readonly address: string;
  readonly title: string;
  readonly site?: string | undefined;
  readonly published?: string | undefined;
  readonly changed?: string | undefined;
  readonly challenge?: ExtractedChallenge | undefined;
  /** A cookie or consent dialog hides the page behind it. Say what it is; never answer it. */
  readonly dialog?: string | undefined;
  readonly text?: string | undefined;
  readonly products?: readonly ExtractedProduct[] | undefined;
  /** Visible lines around prices, never used to fill product fields. */
  readonly seenPrices?: readonly string[] | undefined;
  readonly links?: readonly ExtractedLink[] | undefined;
  readonly list?: readonly ExtractedListItem[] | undefined;
  readonly matches?: readonly string[] | undefined;
  readonly cut?: ExtractionCut | undefined;
}

/** One page as browser_read returns it. A failed page carries `error` and no content. */
export interface ReadPage {
  /** The address that was asked for, when one was. */
  readonly requested?: string | undefined;
  readonly address?: string | undefined;
  readonly title?: string | undefined;
  readonly site?: string | undefined;
  readonly published?: string | undefined;
  readonly changed?: string | undefined;
  readonly challenge?: ExtractedChallenge | undefined;
  readonly dialog?: string | undefined;
  readonly text?: string | undefined;
  readonly products?: readonly ExtractedProduct[] | undefined;
  readonly seenPrices?: readonly string[] | undefined;
  readonly links?: readonly ExtractedLink[] | undefined;
  readonly list?: readonly ExtractedListItem[] | undefined;
  readonly matches?: readonly string[] | undefined;
  readonly cut?: ExtractionCut | undefined;
  readonly readAt: string;
  readonly what?: ReadWhat | undefined;
  readonly error?: string | undefined;
  /** The user hasn't answered the permission question yet. */
  readonly waiting?: boolean | undefined;
}

export interface ReadRequest {
  /** Up to 10 addresses, read one after the other. Without any, the page in front is read. */
  readonly addresses?: readonly string[] | undefined;
  readonly what?: ReadWhat | undefined;
  readonly find?: string | undefined;
}

/** One page the driver is about to read. The host checks permission, logs and draws the cursor. */
export interface ReadStep {
  readonly index: number;
  /** The address being read, or the address of the page in front. */
  readonly address: string;
  readonly scope?: string | undefined;
}

export interface ReadPageDecision {
  /** Replacement for the page, when the host had to change or withhold it. */
  readonly page?: ReadPage | undefined;
  /** When set, no later address may be read. */
  readonly stop?: string | undefined;
}

export interface ReadBatch extends ReadRequest {
  readonly onStep: (step: ReadStep) => Promise<void>;
  readonly onResult?: ((index: number, page: ReadPage) => Promise<ReadPageDecision | undefined> | ReadPageDecision | undefined) | undefined;
}

export interface ReadResult {
  readonly pages: readonly ReadPage[];
  /** Why the rest wasn't read, such as a pause or a lost connection. */
  readonly stopped?: string | undefined;
}

/** The smallest part of a DOM the extraction needs. A real Document and the test parser both fit it. */
export interface DocNodeLike {
  readonly nodeType: number;
  readonly textContent: string | null;
  readonly parentElement?: DocNodeLike | null | undefined;
}

export interface DocElementLike extends DocNodeLike {
  readonly tagName: string;
  readonly childNodes: ArrayLike<DocNodeLike>;
  getAttribute(name: string): string | null;
}

export interface DocLike {
  readonly title?: string | undefined;
  readonly documentElement: DocElementLike | null;
  readonly body: DocElementLike | null;
}

export interface ExtractOptions {
  readonly what?: ReadWhat | undefined;
  readonly find?: string | undefined;
  /** The address of the document, used for its site, its display address and relative links. */
  readonly address: string;
  /** HTTP status of the document, when the driver knows it. */
  readonly status?: number | undefined;
}
