const attribute = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** What a person pastes into their own site to show the form there. Taller forms scroll inside the frame. */
export const embedCode = (url: string, title: string) =>
  `<iframe src="${attribute(url)}" title="${attribute(title.trim() || "Form")}" width="100%" height="700" style="border:0" loading="lazy"></iframe>`;

/** Whether the page is inside another page's frame. */
export const isFramed = (win: Window) => win.self !== win.top;

/**
 * Goes to a form's after-submit link. An embedded form moves the whole page, as most sites refuse to open in a frame.
 * A browser can refuse that too (it wants a recent click): then nothing moves, and the Continue link is the way on.
 */
export function leaveForm(url: string, win: Window): void {
  if (!isFramed(win)) return win.location.assign(url);
  try {
    win.top!.location.href = url;
  } catch {
    // Refused: stay on the message.
  }
}
