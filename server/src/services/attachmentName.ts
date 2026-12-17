export function splitAttachmentName(name: string) {
  const match = /(?<=.)\.[\p{L}\d][\p{L}\d_+\-]{0,19}$/u.exec(name);
  return match
    ? { stem: name.slice(0, match.index), extension: match[0] }
    : { stem: name, extension: '' };
}
