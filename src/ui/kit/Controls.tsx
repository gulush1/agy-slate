import type { ComponentChildren } from 'preact';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  pressed?: boolean;
  type?: 'button' | 'submit' | 'reset';
  onClick?: (event: MouseEvent) => void;
  title?: string;
  children?: ComponentChildren;
}

export interface IconButtonProps {
  label: string;
  onClick?: (event: MouseEvent) => void;
  disabled?: boolean;
  active?: boolean;
  children?: ComponentChildren;
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string> {
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
}

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export interface TabsProps<T extends string> {
  value: T;
  items: ReadonlyArray<TabItem<T>>;
  onChange: (id: T) => void;
}

export interface InputProps {
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  type?: 'text' | 'search' | 'password' | 'number';
  autoFocus?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
}

export interface TextAreaProps {
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  rows?: number;
  mono?: boolean;
  readOnly?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  disabled = false,
  pressed,
  type = 'button',
  onClick,
  title,
  children,
}: ButtonProps) {
  return (
    <button
      type={type}
      class="sl-btn"
      data-variant={variant}
      data-size={size}
      aria-pressed={pressed}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function IconButton({
  label,
  onClick,
  disabled = false,
  active = false,
  children,
}: IconButtonProps) {
  return (
    <button
      type="button"
      class="sl-icon-btn"
      aria-label={label}
      title={label}
      disabled={disabled}
      data-active={active ? '1' : undefined}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      class="sl-switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-checked={checked ? '1' : undefined}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
    />
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled = false,
}: SegmentedProps<T>) {
  return (
    <div
      class="sl-segmented"
      role="radiogroup"
      aria-disabled={disabled || undefined}
      data-disabled={disabled ? '1' : undefined}
    >
      {options.map((option) => {
        const isActive = option.value === value;
        const isDisabled = disabled || Boolean(option.disabled);
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            disabled={isDisabled}
            class="sl-seg-item"
            data-active={isActive ? '1' : undefined}
            onClick={() => {
              if (!isDisabled && !isActive) onChange(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Tabs<T extends string>({ value, items, onChange }: TabsProps<T>) {
  return (
    <div class="sl-tabs" role="tablist">
      {items.map((item) => {
        const isActive = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            class="sl-tab"
            data-active={isActive ? '1' : undefined}
            onClick={() => {
              if (!isActive) onChange(item.id);
            }}
          >
            <span>{item.label}</span>
            {item.count !== undefined ? <span class="sl-meta">{item.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function Input({
  value,
  onInput,
  placeholder,
  type = 'text',
  autoFocus = false,
  ariaLabel,
  disabled = false,
}: InputProps) {
  return (
    <input
      class="sl-input"
      type={type}
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      disabled={disabled}
      onInput={(event) => onInput(event.currentTarget.value)}
    />
  );
}

export function TextArea({
  value,
  onInput,
  placeholder,
  rows = 8,
  mono = false,
  readOnly = false,
}: TextAreaProps) {
  return (
    <textarea
      class={mono ? 'sl-textarea sl-mono' : 'sl-textarea'}
      value={value}
      placeholder={placeholder}
      rows={rows}
      readOnly={readOnly}
      onInput={(event) => onInput(event.currentTarget.value)}
    />
  );
}
