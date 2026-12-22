import { describe, expect, it } from "vitest";
import {
  FtpClient,
  parseFtpList,
  parseFtpResponseLines,
  splitFtpResponse,
} from "./ftp.js";
import { FakeByteSocket } from "./test-socket.js";

interface FakeFtpOptions {
  readonly listData?: string;
  readonly fileData?: Buffer;
  readonly failEpsv?: boolean;
  readonly missing?: readonly string[];
}

function fakeFtpServer(options: FakeFtpOptions = {}) {
  const commands: string[] = [];
  const controlSockets: FakeByteSocket[] = [];
  const dataSockets: FakeByteSocket[] = [];
  let pendingData: FakeByteSocket | undefined;
  let activeData: FakeByteSocket | undefined;

  const makeData = (ended = true, incoming: Buffer | string = Buffer.alloc(0)) => {
    const socket = new FakeByteSocket({ incoming, ended });
    dataSockets.push(socket);
    return socket;
  };

  const handle = (data: Buffer, socket: FakeByteSocket): void => {
    const command = data.toString("utf8").replace(/\r?\n$/, "");
    commands.push(command);
    if (command.startsWith("USER ")) {
      socket.push("331 Password required\r\n");
      return;
    }
    if (command.startsWith("PASS ")) {
      socket.push("230 Logged in\r\n");
      return;
    }
    if (command === "TYPE I") {
      socket.push("200 Type set to I\r\n");
      return;
    }
    if (command === "EPSV") {
      if (options.failEpsv === true) {
        socket.push("502 EPSV not supported\r\n");
        return;
      }
      pendingData = makeData(true);
      socket.push("229 Entering Extended Passive Mode (|||50001|)\r\n");
      return;
    }
    if (command === "PASV") {
      pendingData = makeData(true);
      socket.push("227 Entering Passive Mode (192,168,1,50,195,81)\r\n");
      return;
    }
    if (command.startsWith("LIST ")) {
      socket.push("150 Opening data connection\r\n");
      const dataSocket = activeData;
      activeData = undefined;
      pendingData = undefined;
      if (dataSocket !== undefined) {
        dataSocket.push(options.listData ?? "");
        dataSocket.end();
      }
      socket.push("226 Transfer complete\r\n");
      return;
    }
    if (command.startsWith("RETR ")) {
      const path = command.slice(5);
      if (options.missing?.includes(path) === true) {
        socket.push("550 No such file\r\n");
        pendingData = undefined;
        activeData = undefined;
        return;
      }
      socket.push("150 Opening data connection\r\n");
      const dataSocket = activeData;
      activeData = undefined;
      pendingData = undefined;
      if (dataSocket !== undefined) {
        dataSocket.push(options.fileData ?? Buffer.from("file data"));
        dataSocket.end();
      }
      socket.push("226 Transfer complete\r\n");
      return;
    }
    if (command.startsWith("STOR ")) {
      socket.push("150 Opening data connection\r\n");
      pendingData = undefined;
      activeData = undefined;
      socket.push("226 Transfer complete\r\n");
      return;
    }
    if (command.startsWith("MKD ")) {
      socket.push("257 Directory created\r\n");
      return;
    }
    socket.push("500 Unknown command\r\n");
  };

  const open = async ({ port }: { port: number }) => {
    if (port === 5000) {
      const socket = new FakeByteSocket({
        incoming: "220 Ghosthands test FTP ready\r\n",
        onWrite: handle,
      });
      controlSockets.push(socket);
      return socket;
    }
    const dataSocket = pendingData;
    pendingData = undefined;
    if (dataSocket === undefined) throw new Error(`No fake data socket for port ${port}.`);
    activeData = dataSocket;
    return dataSocket;
  };

  return { open, commands, controlSockets, dataSockets };
}

const UNIX_LIST = [
  "total 12",
  "drwxr-xr-x 1 1000 1000 0 Jan 01 12:00 .",
  "drwxr-xr-x 1 1000 1000 0 Jan 01 12:00 ..",
  "drwxr-xr-x 1 1000 1000 0 Jan 01 12:00 hb",
  "-rw-r--r-- 1 1000 1000 1234 Jan 01 2026 app.nro",
  "-rw-r--r-- 1 1000 1000 55 Jan 01 12:00 two words.txt",
].join("\r\n");

describe("FTP parsing", () => {
  it("parses Unix and DOS listings", () => {
    expect(parseFtpList(UNIX_LIST, "/switch")).toEqual([
      { name: "hb", path: "/switch/hb", kind: "directory" },
      { name: "app.nro", path: "/switch/app.nro", kind: "file", size: 1234 },
      { name: "two words.txt", path: "/switch/two words.txt", kind: "file", size: 55 },
    ]);
    const dos = "01-02-26  03:04PM       <DIR>          hb\r\n01-02-26  03:04PM              123 app.nro\r\n";
    expect(parseFtpList(dos, "/")).toEqual([
      { name: "hb", path: "/hb", kind: "directory" },
      { name: "app.nro", path: "/app.nro", kind: "file", size: 123 },
    ]);
  });

  it("parses single and multi-line replies", () => {
    expect(splitFtpResponse("220 ready")).toEqual({ code: 220, lines: ["ready"], text: "ready" });
    const multi = parseFtpResponseLines(["220-first", "second", "220 third"]);
    expect(multi?.code).toBe(220);
    expect(multi?.text).toContain("first");
    expect(multi?.text).toContain("third");
  });
});

describe("Switch FTP client", () => {
  it("lists a folder using EPSV and parses entries", async () => {
    const server = fakeFtpServer({ listData: UNIX_LIST });
    const client = new FtpClient({ host: "192.168.1.50", open: server.open });
    const entries = await client.list("/switch");
    expect(entries.map((entry) => entry.name)).toEqual(["hb", "app.nro", "two words.txt"]);
    expect(server.commands).toContain("USER anonymous");
    expect(server.commands).toContain("TYPE I");
    expect(server.commands).toContain("EPSV");
    expect(server.commands).toContain("LIST /switch");
    await client.close();
  });

  it("falls back to PASV when EPSV is refused", async () => {
    const server = fakeFtpServer({ failEpsv: true, listData: UNIX_LIST });
    const client = new FtpClient({ host: "192.168.1.50", open: server.open });
    const entries = await client.list("/switch");
    expect(entries).toHaveLength(3);
    expect(server.commands).toContain("PASV");
  });

  it("downloads and uploads files", async () => {
    const server = fakeFtpServer({ fileData: Buffer.from("hello switch") });
    const client = new FtpClient({ host: "192.168.1.50", open: server.open });
    const chunks: Buffer[] = [];
    const bytes = await client.download("/Nintendo/Album/a.jpg", (chunk) => {
      chunks.push(Buffer.from(chunk));
    });
    expect(bytes).toBe(12);
    expect(Buffer.concat(chunks).toString("utf8")).toBe("hello switch");

    const uploadServer = fakeFtpServer();
    const uploader = new FtpClient({ host: "192.168.1.50", open: uploadServer.open });
    await uploader.upload("/switch/app.nro", Buffer.from("nro"));
    expect(uploadServer.commands).toContain("STOR /switch/app.nro");
    expect(uploadServer.dataSockets[0]?.text).toBe("nro");
  });

  it("copies game files through ftpd", async () => {
    const server = fakeFtpServer({ fileData: Buffer.from("game") });
    const client = new FtpClient({ host: "192.168.1.50", open: server.open });
    await client.download("/games/game.nsp", () => undefined);
    await client.upload("/games/game.xci", Buffer.from("x"));
    expect(server.commands).toContain("RETR /games/game.nsp");
    expect(server.commands).toContain("STOR /games/game.xci");
  });

  it("returns undefined for a missing text file and rejects unsafe paths", async () => {
    const server = fakeFtpServer({ missing: ["/atmosphere/version.txt"] });
    const client = new FtpClient({ host: "192.168.1.50", open: server.open });
    await expect(client.getTextFile("/atmosphere/version.txt")).resolves.toBeUndefined();
    await expect(client.list("/switch\r\nDELE x")).rejects.toThrow(/absolute Switch path/);
  });
});
