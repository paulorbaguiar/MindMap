// The app's dialogs: a shadcn Dialog with a title, an optional hint, the body
// and a row of actions. Mount it inside <AnimatePresence> so it animates out.
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export function Modal({
  title,
  hint,
  onClose,
  className,
  children,
  actions,
  hideTitle,
}: {
  title: string;
  hint?: React.ReactNode;
  onClose: () => void;
  className?: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  /** keep the title for screen readers only (the search box) */
  hideTitle?: boolean;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn("modal", className)} showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader className={hideTitle ? "sr-only" : undefined}>
          <DialogTitle>{title}</DialogTitle>
          {hint && <DialogDescription className="leading-relaxed">{hint}</DialogDescription>}
        </DialogHeader>
        {children}
        {actions && <DialogFooter className="items-center">{actions}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}
