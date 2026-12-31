/**
 * Copies text, including where `navigator.clipboard` does not exist.
 *
 * Browsers only provide it on https and localhost, and a table testing over
 * wifi is on http://192.168.x.x. The hidden field is the old way, and still
 * works there. Throws if both fail.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  const ok = document.execCommand("copy");
  field.remove();
  if (!ok) throw new Error("copy failed");
}
