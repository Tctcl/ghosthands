export interface Socket {
  send(text: string): void;
  close(): void;
  onOpen(listener: () => void): void;
  onMessage(listener: (text: string) => void): void;
  onClose(listener: () => void): void;
  onError(listener: () => void): void;
}

export type SocketFactory = (url: string) => Socket;

/** Wraps the browser's WebSocket. Messages that are not text close the socket: the protocol is JSON text only. */
export function webSocketFactory(url: string): Socket {
  const socket = new WebSocket(url);
  const openListeners: (() => void)[] = [];
  const messageListeners: ((text: string) => void)[] = [];
  const closeListeners: (() => void)[] = [];
  const errorListeners: (() => void)[] = [];
  let opened = false;
  let closed = false;

  const fireClose = (): void => {
    if (closed) return;
    closed = true;
    for (const listener of closeListeners) listener();
  };

  socket.addEventListener("open", () => {
    opened = true;
    for (const listener of openListeners) listener();
  });
  socket.addEventListener("message", (event) => {
    if (typeof event.data !== "string") {
      socket.close(1008);
      return;
    }
    for (const listener of messageListeners) listener(event.data);
  });
  socket.addEventListener("close", fireClose);
  socket.addEventListener("error", () => {
    for (const listener of errorListeners) listener();
    if (!opened || socket.readyState === WebSocket.CLOSED) fireClose();
  });

  return {
    send(text) {
      if (socket.readyState !== WebSocket.OPEN) throw new Error("Socket is not open.");
      socket.send(text);
    },
    close() {
      try {
        if (socket.readyState === WebSocket.OPEN) socket.close(1000);
        else socket.close();
      } catch {
        // Already closed.
      }
      fireClose();
    },
    onOpen(listener) {
      openListeners.push(listener);
    },
    onMessage(listener) {
      messageListeners.push(listener);
    },
    onClose(listener) {
      closeListeners.push(listener);
    },
    onError(listener) {
      errorListeners.push(listener);
    },
  };
}
