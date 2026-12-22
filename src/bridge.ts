import { createConnection } from "node:net";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
export const credential = /^([a-f0-9-]{36})\.([A-Za-z0-9+/]{43}=)$/;
export function seal(key: Buffer, aad: string, value: unknown) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  return Buffer.concat([
    iv,
    c.update(JSON.stringify(value)),
    c.final(),
    c.getAuthTag(),
  ]).toString("base64");
}
export function open(key: Buffer, aad: string, body: string) {
  const box = Buffer.from(body, "base64"),
    c = createDecipheriv("aes-256-gcm", key, box.subarray(0, 12));
  c.setAAD(Buffer.from(aad));
  c.setAuthTag(box.subarray(-16));
  return JSON.parse(
    Buffer.concat([c.update(box.subarray(12, -16)), c.final()]).toString(),
  );
}
// One challenge, one request, one response. Never accept a host from the model.
export async function call(token: string, request: unknown, port = 47831) {
  const match = credential.exec(token);
  if (!match) throw Error("Pair this profile with FlowTime first.");
  const [, id, secret] = match,
    key = Buffer.from(secret, "base64");
  const socket = createConnection({ host: "127.0.0.1", port });
  try {
    socket.setTimeout(120000, () =>
      socket.destroy(
        Error("Timed out. Check get_change_status before retrying."),
      ),
    );
    let challenge = "",
      pending = "";
    for await (const chunk of socket) {
      pending += chunk.toString("ascii");
      if (pending.length > (challenge ? 4000000 : 40))
        throw Error("Invalid frame");
      if (!pending.includes("\n")) continue;
      const line = pending.split("\n")[0];
      pending = "";
      if (!challenge) {
        if (!/^[a-f0-9-]{36}$/.test(line)) throw Error("Invalid challenge");
        challenge = line;
        const packet =
          id + "." + seal(key, "request:" + challenge, request) + "\n";
        if (packet.length > 240000) throw Error("Split into smaller batches.");
        socket.write(packet);
      } else {
        const reply = open(key, "response:" + challenge, line);
        if (reply.error) throw Error(String(reply.error));
        return reply;
      }
    }
    throw Error("Connection closed. Check pairing and change status.");
  } finally {
    socket.destroy();
  }
}
