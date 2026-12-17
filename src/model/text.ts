export const tutorByteLimit = 8000;

export function utf8Bytes(value: string) {
  return new TextEncoder().encode(value).length;
}

export function composeTutorText(parts: {
  courseTitle?: string | null;
  note: string;
  attachments: readonly { name: string; text: string }[];
}) {
  const chunks: string[] = [];
  if (parts.courseTitle) chunks.push(`Course: ${parts.courseTitle}`);
  const note = parts.note.trim();
  if (note) chunks.push(note);
  for (const file of parts.attachments) {
    chunks.push(`Attached file ${file.name}:\n${file.text}`);
  }
  const text = chunks.join("\n\n");
  return { text, bytes: utf8Bytes(text), limit: tutorByteLimit };
}

export function plainTextFile(file: File, text: string) {
  if (file.size > 100_000)
    return "That file is larger than 100 KB. Attach a shorter excerpt.";
  if (text.includes("\u0000")) return "Only plain text files can be attached.";
  return null;
}
