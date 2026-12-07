'use client';

import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, AlertCircle, Loader2, Save } from 'lucide-react';
import { cn } from '../../lib/utils';
import { motionTransitions } from '../../lib/motion-tokens';

// Easy UI's `morphing-button` (easyui.site, MIT): one button that morphs between Idle, Loading,
// Success and Error without the box changing size. Styled on this app's own tokens (card / line /
// body / mint / rose) rather than the registry's dark-only ones, so it reads the same in every
// brand and in dark mode. The caller owns `status`.

export type ButtonStatusState = 'idle' | 'loading' | 'success' | 'error';
export type MorphingButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type MorphingButtonSize = 'sm' | 'md';

export interface MorphingButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onAnimationStart' | 'onDrag' | 'onDragEnd' | 'onDragStart' | 'style'> {
  /** Current state of button */
  status?: ButtonStatusState;
  /** Idle state label */
  idleText?: string;
  /** Loading state label */
  loadingText?: string;
  /** Success state label */
  successText?: string;
  /** Error state label */
  errorText?: string;
  /** Visual variant tone */
  variant?: MorphingButtonVariant;
  size?: MorphingButtonSize;
  /** Custom idle icon */
  idleIcon?: React.ReactNode;
  /** Custom success icon */
  successIcon?: React.ReactNode;
  /** Custom error icon */
  errorIcon?: React.ReactNode;
  /** Click action handler */
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** Custom class name */
  className?: string;
}

const VARIANT: Record<MorphingButtonVariant, string> = {
  primary: 'grad-brand shadow-brand border-transparent font-bold text-white',
  secondary: 'border-line-2 bg-card font-semibold text-body hover:border-brand',
  danger: 'border-[rgba(255,84,104,0.35)] bg-card font-bold text-pink hover:bg-[rgba(255,84,104,0.06)]',
  ghost: 'border-transparent bg-transparent font-semibold text-muted hover:text-body',
};

// A fixed minimum width per size is what keeps the button from jumping as its label changes.
const SIZE: Record<MorphingButtonSize, string> = {
  sm: 'h-8 min-w-[112px] rounded-[9px] px-2.5 text-[12px]',
  md: 'h-9 min-w-[124px] rounded-[10px] px-3 text-[13px]',
};

export const MorphingButton: React.FC<MorphingButtonProps> = ({
  status = 'idle',
  idleText = 'Save Changes',
  loadingText = 'Saving...',
  successText = 'Saved',
  errorText = 'Failed',
  variant = 'secondary',
  size = 'md',
  idleIcon = <Save className="size-3.5" />,
  successIcon = <Check className="size-3.5 text-mint" />,
  errorIcon = <AlertCircle className="size-3.5 text-rose" />,
  disabled = false,
  onClick,
  className,
  type = 'button',
  ...props
}) => {
  const isLoading = status === 'loading';
  const isSuccess = status === 'success';
  const isError = status === 'error';

  return (
    <motion.button
      type={type}
      whileTap={disabled || isLoading ? undefined : { scale: 0.97 }}
      transition={motionTransitions.springSnappy}
      disabled={disabled || isLoading}
      aria-busy={isLoading}
      onClick={onClick}
      className={cn(
        'relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden whitespace-nowrap border transition-colors duration-200',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        VARIANT[variant],
        SIZE[size],
        isLoading && 'cursor-progress',
        disabled && 'cursor-not-allowed opacity-50',
        className
      )}
      {...props}
    >
      <span aria-live="polite" className="contents">
        <AnimatePresence mode="wait" initial={false}>
          {isLoading && (
            <motion.span
              key="loading"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={motionTransitions.springSnappy}
              className="flex items-center gap-1.5"
            >
              <Loader2 className="size-3.5 animate-spin" />
              <span>{loadingText}</span>
            </motion.span>
          )}

          {isSuccess && (
            <motion.span
              key="success"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={motionTransitions.springSnappy}
              className="flex items-center gap-1.5 font-semibold text-mint"
            >
              {successIcon}
              <span>{successText}</span>
            </motion.span>
          )}

          {isError && (
            <motion.span
              key="error"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={motionTransitions.springSnappy}
              className="flex items-center gap-1.5 font-semibold text-rose"
            >
              {errorIcon}
              <span>{errorText}</span>
            </motion.span>
          )}

          {status === 'idle' && (
            <motion.span
              key="idle"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={motionTransitions.springSnappy}
              className="flex items-center gap-1.5"
            >
              {idleIcon}
              <span>{idleText}</span>
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    </motion.button>
  );
};
