import React, { useEffect, useId, useRef } from 'react';
import { KhqrLogo } from './KhqrAssets';
import {
  CaretLeft,
  CheckCircle,
  WarningCircle,
  Info,
  Minus,
  Plus,
  Backspace,
  X,
} from '@phosphor-icons/react';

/* ---------------- BUTTONS ---------------- */
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'tertiary' | 'destructive';
  size?: 'md' | 'lg';
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'lg',
  fullWidth = true,
  className = '',
  children,
  disabled,
  ...rest
}) => {
  const base =
    'pressable inline-flex items-center justify-center gap-2 font-semibold select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] focus-visible:ring-offset-2 disabled:opacity-45 disabled:pointer-events-none';
  const sizes = size === 'lg' ? 'min-h-[48px] px-4 py-3 text-[15px] rounded-xl' : 'min-h-[44px] px-3.5 py-2 text-[14px] rounded-lg';

  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'bg-[#15803D] text-white hover:bg-[#14532D] shadow-xs',
    secondary: 'bg-white text-[#17211B] border border-[#E2E8F0] hover:bg-[#F7F8FA]',
    tertiary: 'bg-transparent text-[#15803D] hover:bg-[#DCFCE7]/50',
    destructive: 'bg-[#DC2626] text-white hover:bg-[#B91C1C]',
  };

  return (
    <button
      disabled={disabled}
      className={`${base} ${sizes} ${variants[variant]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

/* ---------------- TOP HEADER ---------------- */
interface TopHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightSlot?: React.ReactNode;
}

export const TopHeader: React.FC<TopHeaderProps> = ({ title, subtitle, onBack, rightSlot }) => (
  <header className="sticky top-0 z-20 bg-[#F7F8FA]/95 backdrop-blur-sm border-b border-[#E2E8F0]/80 px-4 py-3 flex items-center justify-between gap-2">
    <div className="flex items-center gap-2 min-w-0">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="pressable w-11 h-11 -ml-2 rounded-xl flex items-center justify-center text-[#17211B] hover:bg-white"
        >
          <CaretLeft size={22} weight="bold" />
        </button>
      )}
      <div className="min-w-0">
        <h1 className="text-[18px] font-bold text-[#17211B] leading-tight truncate">{title}</h1>
        {subtitle && <p className="text-[12px] text-[#64748B] truncate">{subtitle}</p>}
      </div>
    </div>
    {rightSlot && <div className="shrink-0 flex items-center gap-1">{rightSlot}</div>}
  </header>
);

/* ---------------- FORM FIELDS ---------------- */
interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  helper?: string;
  error?: string;
  prefix?: string;
  suffix?: string;
}

export const FormField: React.FC<TextFieldProps> = ({
  label,
  helper,
  error,
  prefix,
  suffix,
  className = '',
  id,
  ...rest
}) => {
  const autoId = useId();
  const inputId = id || autoId;
  const descriptionId = `${inputId}-description`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[14px] font-semibold text-[#17211B]">
        {label}
      </label>
      <div
        className={`flex items-center bg-white rounded-xl border transition-colors min-h-[48px] px-3.5 ${
          error
            ? 'border-[#DC2626] ring-1 ring-[#DC2626]'
            : 'border-[#E2E8F0] focus-within:border-[#15803D] focus-within:ring-1 focus-within:ring-[#15803D]'
        }`}
      >
        {prefix && <span className="text-[15px] font-semibold text-[#64748B] mr-2 select-none">{prefix}</span>}
        <input
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={error || helper ? descriptionId : undefined}
          className={`w-full bg-transparent text-[15px] text-[#17211B] placeholder:text-[#94A3B8] focus:outline-none py-2.5 ${className}`}
          {...rest}
        />
        {suffix && <span className="text-[14px] font-medium text-[#64748B] ml-2 select-none">{suffix}</span>}
      </div>
      {error ? (
        <p id={descriptionId} className="text-[12px] text-[#DC2626] font-medium">{error}</p>
      ) : helper ? (
        <p id={descriptionId} className="text-[12px] text-[#64748B] leading-snug">{helper}</p>
      ) : null}
    </div>
  );
};

/* ---------------- SEGMENTED CONTROL ---------------- */
interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (val: T) => void;
}) {
  return (
    <div className="bg-[#EEF1F4] p-1 rounded-xl flex items-center gap-1" role="tablist">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`pressable flex-1 min-h-[40px] px-2.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
              active
                ? 'bg-white text-[#17211B] shadow-xs'
                : 'text-[#64748B] hover:text-[#17211B]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- FILTER CHIPS ---------------- */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (val: T) => void;
}) {
  return (
    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`pressable shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-lg text-[13px] font-semibold border transition-colors ${
              active
                ? 'bg-[#15803D] text-white border-[#15803D]'
                : 'bg-white text-[#17211B] border-[#E2E8F0] hover:bg-[#F7F8FA]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- QUANTITY STEPPER ---------------- */
export const QuantityStepper: React.FC<{
  quantity: number;
  onDecrease: () => void;
  onIncrease: () => void;
  compact?: boolean;
}> = ({ quantity, onDecrease, onIncrease, compact = false }) => {
  const btnSize = compact ? 'w-10 h-10' : 'w-12 h-12';
  return (
    <div className="inline-flex items-center bg-[#F7F8FA] border border-[#E2E8F0] rounded-xl p-0.5">
      <button
        type="button"
        onClick={onDecrease}
        aria-label="Decrease quantity"
        className={`pressable ${btnSize} rounded-lg flex items-center justify-center text-[#17211B] hover:bg-white`}
      >
        <Minus size={16} weight="bold" />
      </button>
      <span className="w-8 text-center text-[15px] font-bold tabular-nums text-[#17211B]">
        {quantity}
      </span>
      <button
        type="button"
        onClick={onIncrease}
        aria-label="Increase quantity"
        className={`pressable ${btnSize} rounded-lg flex items-center justify-center text-[#15803D] hover:bg-[#DCFCE7]`}
      >
        <Plus size={16} weight="bold" />
      </button>
    </div>
  );
};

/* ---------------- STATUS BADGE ---------------- */
export const StatusBadge: React.FC<{
  tone: 'success' | 'warning' | 'error' | 'neutral' | 'khqr';
  children: React.ReactNode;
}> = ({ tone, children }) => {
  const styles = {
    success: 'bg-[#DCFCE7] text-[#14532D]',
    warning: 'bg-[#FEF3C7] text-[#92400E]',
    error: 'bg-[#FEE2E2] text-[#991B1B]',
    neutral: 'bg-[#F1F5F9] text-[#475569]',
    khqr: 'bg-[#FEF2F2] text-[#B91C1C]',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${styles[tone]}`}>
      {tone === 'khqr' ? (
        <>
          <KhqrLogo className="h-2.5 w-auto" decorative />
          <span className="sr-only">{children}</span>
        </>
      ) : children}
    </span>
  );
};

/* ---------------- BOTTOM SHEET ---------------- */
export const BottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, children }) => {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="absolute inset-0 z-50 flex flex-col justify-end bg-[#17211B]/45 backdrop-blur-[1px]">
      <div className="flex-1" onClick={onClose} />
      <div
        role="dialog"
        aria-labelledby={title ? titleId : undefined}
        aria-modal="true"
        className="animate-sheet-enter bg-white rounded-t-2xl border-t border-[#E2E8F0] px-4 pt-3 pb-6 safe-bottom max-h-[85%] overflow-y-auto shadow-xl"
      >
        <div className="w-10 h-1 bg-[#CBD5E1] rounded-full mx-auto mb-3" />
        {title && (
          <div className="flex items-center justify-between mb-3">
            <h2 id={titleId} className="text-[17px] font-bold text-[#17211B]">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="pressable w-10 h-10 -mr-2 rounded-xl flex items-center justify-center text-[#64748B] hover:bg-[#F7F8FA]"
            >
              <X size={20} weight="bold" />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
};

/* ---------------- CONFIRM DIALOG ---------------- */
export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const titleId = useId();
  const bodyId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const cancel = useRef(onCancel); cancel.current = onCancel;
  const isBusy = useRef(busy); isBusy.current = busy;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current;
    const controls = () => Array.from(node?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]') ?? []);
    controls()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusy.current) { event.preventDefault(); cancel.current(); }
      if (event.key === 'Tab') {
        const elements = controls(); const first = elements[0]; const last = elements.at(-1);
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    node?.addEventListener('keydown', onKey);
    return () => { node?.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center p-5 bg-[#17211B]/45 backdrop-blur-[1px]">
      <div
        ref={dialog}
        role="alertdialog"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        aria-busy={busy}
        aria-modal="true"
        className="animate-pop-in bg-white rounded-2xl border border-[#E2E8F0] p-5 w-full max-w-[340px] shadow-xl"
      >
        <h2 id={titleId} className="text-[17px] font-bold text-[#17211B] mb-2">{title}</h2>
        <p id={bodyId} className="text-[14px] text-[#64748B] leading-relaxed mb-5">{body}</p>
        <div className="flex flex-col gap-2">
          <Button disabled={busy} variant={destructive ? 'destructive' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
          <Button disabled={busy} variant="secondary" onClick={onCancel}>
            {cancelLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};

/* ---------------- EMPTY STATE ---------------- */
export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="card-elevated rounded-2xl p-6 text-center flex flex-col items-center">
    <div className="w-12 h-12 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] flex items-center justify-center text-[#64748B] mb-3">
      {icon}
    </div>
    <h3 className="text-[15px] font-bold text-[#17211B] mb-1">{title}</h3>
    <p className="text-[13px] text-[#64748B] leading-relaxed mb-4 max-w-[260px]">{description}</p>
    {action}
  </div>
);

/* ---------------- SKELETON LOADING ---------------- */
export const SkeletonCard: React.FC = () => (
  <div className="card-elevated rounded-2xl p-4 animate-pulse space-y-3">
    <div className="h-3.5 w-28 bg-[#E2E8F0] rounded" />
    <div className="h-8 w-40 bg-[#E2E8F0] rounded" />
    <div className="grid grid-cols-2 gap-2 pt-2">
      <div className="h-10 bg-[#F1F5F9] rounded-xl" />
      <div className="h-10 bg-[#F1F5F9] rounded-xl" />
    </div>
  </div>
);

/* ---------------- NUMERIC KEYPAD ---------------- */
export const NumericKeypad: React.FC<{
  value: string;
  onChange: (next: string) => void;
  allowDecimal?: boolean;
}> = ({ value, onChange, allowDecimal = true }) => {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', allowDecimal ? '.' : '00', '0', 'del'];

  const handlePress = (k: string) => {
    if (k === 'del') {
      onChange(value.slice(0, -1));
      return;
    }
    if (k === '.') {
      if (value.includes('.')) return;
      onChange(value === '' ? '0.' : `${value}.`);
      return;
    }
    if (value.includes('.')) {
      const [, dec] = value.split('.');
      if (dec && dec.length >= 2) return;
    }
    if (value === '0' && k !== '.') {
      onChange(k);
      return;
    }
    if (value.length >= 9) return;
    onChange(`${value}${k}`);
  };

  return (
    <div className="grid grid-cols-3 gap-2">
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => handlePress(k)}
          className="pressable min-h-[48px] rounded-xl bg-white border border-[#E2E8F0] text-[18px] font-bold tabular-nums text-[#17211B] flex items-center justify-center hover:bg-[#F7F8FA]"
        >
          {k === 'del' ? <Backspace size={22} weight="regular" /> : k}
        </button>
      ))}
    </div>
  );
};

/* ---------------- TOAST HOST ---------------- */
export const ToastHost: React.FC<{
  toasts: { id: number; message: string; tone: 'success' | 'error' | 'info' }[];
}> = ({ toasts }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none absolute top-14 left-4 right-4 z-50 flex flex-col gap-2 items-center">
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'error'
            ? WarningCircle
            : toast.tone === 'info'
            ? Info
            : CheckCircle;
        const bg =
          toast.tone === 'error'
            ? 'bg-[#DC2626] text-white'
            : toast.tone === 'info'
            ? 'bg-[#17211B] text-white'
            : 'bg-[#14532D] text-white';
        return (
          <div
            key={toast.id}
            className={`animate-pop-in px-3.5 py-2.5 rounded-xl shadow-lg text-[13px] font-semibold flex items-center gap-2 max-w-full ${bg}`}
          >
            <Icon size={18} weight="fill" className="shrink-0" />
            <span className="truncate">{toast.message}</span>
          </div>
        );
      })}
    </div>
  );
};
