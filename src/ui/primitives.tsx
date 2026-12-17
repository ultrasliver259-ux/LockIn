import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useSession } from "../session.tsx";
import { classColor } from "../model/theme.ts";

export function Button({
  variant = "quiet",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "quiet" | "danger";
}) {
  return (
    <button
      type={type}
      className={`button ${variant} ${className}`.trim()}
      {...props}
    />
  );
}

export function IconButton({
  label,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className="icon-button" aria-label={label} {...props}>
      {children}
    </button>
  );
}

export function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint ? (
        <small className="muted" id={`${id}-hint`}>
          {hint}
        </small>
      ) : null}
    </div>
  );
}

export function Banner({ children }: { children: ReactNode }) {
  return <div className="banner">{children}</div>;
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div className="alert" role="alert">
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p className="muted">{detail}</p>
      {action}
    </div>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div className="loading" role="status">
      <p className="kicker">LockIn</p>
      <h1>{label}</h1>
      <div className="loading-bar" />
    </div>
  );
}

export function ErrorState({
  title,
  detail,
  onRetry,
}: {
  title: string;
  detail: string;
  onRetry?: () => void;
}) {
  return (
    <div className="sheet" role="alert">
      <p className="kicker">Could not continue</p>
      <h1>{title}</h1>
      <p className="lede">{detail}</p>
      {onRetry ? (
        <p>
          <Button variant="primary" onClick={onRetry}>
            Try again
          </Button>
        </p>
      ) : null}
    </div>
  );
}

export function PageTitle({ title, lede }: { title: string; lede?: string }) {
  return (
    <div className="page-head">
      <div>
        <h1 id="page-title" tabIndex={-1}>
          {title}
        </h1>
        {lede ? <p className="lede">{lede}</p> : null}
      </div>
    </div>
  );
}

export function CourseDot({ id }: { id: string }) {
  const { prefs } = useSession();
  return (
    <span
      className="swatch"
      style={{ background: classColor(id, prefs.classColors) }}
      aria-hidden="true"
    />
  );
}

export function Kbd({ children }: { children: string }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Pill({
  tone,
  children,
}: {
  tone: string;
  children: ReactNode;
}) {
  return (
    <span className="pill">
      <span className="dot" data-tone={tone} aria-hidden="true" />
      {children}
    </span>
  );
}
