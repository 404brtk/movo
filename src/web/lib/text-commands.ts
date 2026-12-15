export type TextCommand = "cut" | "copy" | "paste" | "selectAll";

export type TextTarget = {
  element: HTMLElement | null;
  editable: boolean;
  selected: boolean;
  restore: () => void;
};

type TextField = HTMLInputElement | HTMLTextAreaElement;

export const textMenuAttribute = "data-text-menu";

export const focusMovesToTextMenu = ({ relatedTarget }: { relatedTarget: EventTarget | null }) =>
  relatedTarget instanceof Element && relatedTarget.closest(`[${textMenuAttribute}]`) !== null;

const isTextField = (element: Element): element is TextField =>
  (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
  element.selectionStart !== null;

function fieldTarget(field: TextField): TextTarget {
  const { selectionStart, selectionEnd, selectionDirection } = field;
  return {
    element: field,
    editable: !field.readOnly && !field.disabled,
    selected: field.type !== "password" && selectionStart !== selectionEnd,
    restore: () => {
      field.focus({ preventScroll: true });
      field.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
    },
  };
}

function selectionTarget(selection: Selection, focus: HTMLElement | null, editable: boolean) {
  const range = selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
  return {
    element: focus,
    editable,
    selected: Boolean(range && !range.collapsed),
    restore: () => {
      focus?.focus({ preventScroll: true });
      if (!range) return;
      selection.removeAllRanges();
      selection.addRange(range);
    },
  };
}

export function textTargetAt(target: EventTarget | null): TextTarget | null {
  if (!(target instanceof Element)) return null;
  const field = target.closest("input, textarea");
  if (field && isTextField(field)) return fieldTarget(field);
  const selection = getSelection();
  if (!selection) return null;
  const editor = target.closest<HTMLElement>("[contenteditable]");
  if (editor?.isContentEditable) return selectionTarget(selection, editor, true);
  if (selection.isCollapsed || !selection.containsNode(target, true)) return null;
  return selectionTarget(selection, null, false);
}

export async function runTextCommand(target: TextTarget, command: TextCommand) {
  target.restore();
  if (command === "paste") {
    const text = await navigator.clipboard.readText();
    target.restore();
    if (!document.execCommand("insertText", false, text)) throw new Error("Could not paste text");
    return;
  }
  if (!document.execCommand(command)) throw new Error(`Could not run the ${command} command`);
}
