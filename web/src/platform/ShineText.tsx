export function ShineText({ text }: { text: string }) {
  return (
    <code className="shine">
      {text}
      <span className="shine-glint" aria-hidden="true"><span>{text}</span></span>
    </code>
  );
}
