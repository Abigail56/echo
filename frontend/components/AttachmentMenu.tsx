import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';

export default function AttachmentMenu({
  canAddToBrain,
  disabled,
  uploading,
  onAddToBrain,
  hidden = false,
}: {
  canAddToBrain: boolean;
  disabled: boolean;
  uploading: boolean;
  onAddToBrain: () => void;
  hidden?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    containerRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();

    function closeOnOutsideClick(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false);
    }

    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [open]);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }

    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    );
    if (!items.length) return;
    const currentIndex = items.findIndex(item => item === document.activeElement);
    const activeIndex = currentIndex < 0 && event.key === 'ArrowUp' ? 0 : currentIndex;
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[nextIndex]?.focus();
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    setOpen(false);
  }

  return <div ref={containerRef} className="echo-attachment-menu" hidden={hidden} onBlur={handleBlur}>
    <button
      ref={triggerRef}
      className="echo-composer-icon-button"
      type="button"
      aria-label={uploading ? 'Adding a document to ECHO Brain' : 'Add content'}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls="echo-add-content-menu"
      title="Add content"
      disabled={disabled || uploading}
      onClick={() => setOpen(value => !value)}
    >
      {uploading ? <span className="echo-composer-spinner" aria-hidden="true" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>}
    </button>
    {open ? <div
      id="echo-add-content-menu"
      className="echo-attachment-popover"
      role="menu"
      aria-label="Add content"
      onKeyDown={handleMenuKeyDown}
    >
      <p className="echo-attachment-menu-heading">Add content</p>
      <button className="echo-attachment-option" type="button" role="menuitem" disabled>
        <strong>Attach to this conversation</strong>
        <span>Conversation-specific attachments are not supported yet.</span>
      </button>
      <button
        className="echo-attachment-option"
        type="button"
        role="menuitem"
        disabled={!canAddToBrain || disabled || uploading}
        onClick={() => {
          setOpen(false);
          onAddToBrain();
        }}
      >
        <strong>{uploading ? 'Adding to ECHO Brain…' : 'Add to ECHO Brain'}</strong>
        <span>{canAddToBrain ? 'Upload a document as private knowledge.' : 'Create a private ECHO to add knowledge.'}</span>
      </button>
      <button className="echo-attachment-option" type="button" role="menuitem" disabled>
        <strong>Use an existing document</strong>
        <span>Direct document selection is not available yet. You can ask ECHO about saved documents by name.</span>
      </button>
    </div> : null}
  </div>;
}
