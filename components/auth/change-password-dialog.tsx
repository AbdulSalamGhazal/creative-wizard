"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Callout } from "@/components/ui/callout";
import { Field } from "@/components/ui/field";
import { changePassword } from "@/app/actions/session";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ChangePasswordDialog({ open, onOpenChange }: Props) {
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNewPwd] = useState("");
  const [confirmPassword, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  const reset = () => {
    setCurrent("");
    setNewPwd("");
    setConfirm("");
    setError(null);
    setSuccess(false);
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      const res = await safeAction(() =>
        changePassword({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      );
      if (!res.ok) {
        // A form shows its failure INLINE (ui-system): once, in the banner —
        // it used to show a red line AND a toast for the same failure.
        toastActionFailure(res, "Couldn't change the password", { inline: setError });
        return;
      }
      setSuccess(true);
      setCurrent("");
      setNewPwd("");
      setConfirm("");
      toast.success("Password updated");
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (isPending) return; // don't allow closing mid-save
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            Pick something only you would know. Minimum 8 characters.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Current password" htmlFor="cp-current">
            <Input
              id="cp-current"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
            />
          </Field>
          <Field label="New password" htmlFor="cp-new">
            <Input
              id="cp-new"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPwd(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </Field>
          <Field label="Confirm new password" htmlFor="cp-confirm">
            <Input
              id="cp-confirm"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </Field>
          {error && <Callout role="alert">{error}</Callout>}
          {success && (
            <p className="text-xs font-medium text-pos">
              Password updated. Use the new password next time you sign in.
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Close
            </Button>
            <Button
              type="submit"
              disabled={
                isPending ||
                !currentPassword ||
                newPassword.length < 8 ||
                confirmPassword.length < 8
              }
            >
              {isPending ? "Saving…" : "Update password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
