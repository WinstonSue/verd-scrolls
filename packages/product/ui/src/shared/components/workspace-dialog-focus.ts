import { useEffect, useRef, type RefObject } from 'react';

type DialogActivation = 'pointer' | 'keyboard';
const activationByDocument = new WeakMap<Document, DialogActivation>();
const pointerFocusAttribute = 'data-dialog-pointer-focus';

export function trackWorkspaceDialogActivation(document: Document) {
  const pointer = () => activationByDocument.set(document, 'pointer');
  const keyboard = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') activationByDocument.set(document, 'keyboard');
  };
  document.addEventListener('pointerdown', pointer, true);
  document.addEventListener('keydown', keyboard, true);
  return () => {
    document.removeEventListener('pointerdown', pointer, true);
    document.removeEventListener('keydown', keyboard, true);
  };
}

function suppressPointerFocusRing(opener: HTMLElement) {
  opener.setAttribute(pointerFocusAttribute, '');
  const clear = () => {
    opener.removeAttribute(pointerFocusAttribute);
    opener.removeEventListener('blur', clear);
    opener.removeEventListener('keydown', clear, true);
  };
  opener.addEventListener('blur', clear);
  opener.addEventListener('keydown', clear, true);
  return clear;
}

export function useWorkspaceNativeDialog(
  ref: RefObject<HTMLDialogElement | null>,
  options: {
    restoreFocus?: boolean;
    activation?: DialogActivation;
    initialFocus?: string;
  } = {},
) {
  // These options describe how this instance was opened.
  const opening = useRef(options);
  useEffect(() => {
    const { restoreFocus = true, activation, initialFocus } = opening.current;
    const dialog = ref.current;
    if (!dialog) return;
    const document = dialog.ownerDocument;
    const active = document.activeElement;
    const opener = active instanceof HTMLElement ? active : null;
    const pointer =
      (activation ?? activationByDocument.get(document)) === 'pointer';
    dialog.showModal();
    if (initialFocus) dialog.querySelector<HTMLElement>(initialFocus)?.focus();

    return () => {
      const focusBelongsToDialog = () => {
        const active = document.activeElement;
        return (
          !active ||
          active === document.body ||
          active === opener ||
          dialog.contains(active)
        );
      };
      const returnTo =
        restoreFocus &&
        opener?.isConnected &&
        opener !== document.body &&
        !opener.matches(':disabled, [aria-disabled="true"]') &&
        focusBelongsToDialog()
          ? opener
          : null;
      // Native close can restore focus on its own, before an explicit focus call.
      const clear =
        pointer && returnTo?.matches('button, [role="button"], a[href]')
          ? suppressPointerFocusRing(returnTo)
          : undefined;
      dialog.close();
      if (
        returnTo &&
        focusBelongsToDialog() &&
        document.activeElement !== returnTo
      )
        returnTo.focus({ preventScroll: true });
      if (document.activeElement !== returnTo) clear?.();
    };
  }, [ref]);
}
