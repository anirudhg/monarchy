/** The "‹ Settings" link at the top of a page opened over a tab or another page. */
export function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button
      type="button"
      className="link-button back"
      aria-label={`Back to ${label}`}
      onClick={onBack}
    >
      ‹ {label}
    </button>
  );
}
