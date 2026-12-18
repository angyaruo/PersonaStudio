import { UPLOAD_PART_CHARS, type ImageUploadPart } from "../shared/types";

// One ordered upload at a time per frontend session. Keep abandoned transfers short-lived.
interface PartialImage {
  id: string;
  pieces: string[];
  timer: ReturnType<typeof setTimeout>;
}
const pending = new Map<string, PartialImage>();

export function receiveImagePart(userId: string, session: string | undefined, msg: ImageUploadPart) {
  const key = JSON.stringify([userId, session]);
  const id = JSON.stringify([msg.transferId, msg.personaId, msg.destination, msg.filename]);
  const previous = pending.get(key);
  if (msg.index !== 0 && (!previous || previous.id !== id || previous.pieces.length !== msg.index)) {
    throw new Error("Incomplete image transfer. Please try this image again.");
  }
  if (previous) {
    clearTimeout(previous.timer);
    pending.delete(key);
  }
  if (!msg.data || msg.data.length > UPLOAD_PART_CHARS || msg.index >= 128) {
    throw new Error("Invalid or oversized image transfer.");
  }
  const pieces = msg.index ? previous!.pieces : [];
  pieces.push(msg.data);
  if (msg.last) return pieces.join("");
  pending.set(key, { id, pieces, timer: setTimeout(() => pending.delete(key), 60_000) });
  return null;
}
