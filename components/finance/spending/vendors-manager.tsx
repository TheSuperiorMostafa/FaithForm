"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus, Store } from "lucide-react";
import { toast } from "sonner";

import { saveVendor, setVendorActive } from "@/app/dashboard/finance/spending/actions";
import { Field } from "@/components/finance/fields";
import { BackToSpending, FormError, SubsectionHeader } from "@/components/finance/spending/shared";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { List } from "@/components/ui/list-row";
import { SectionHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { undoToast } from "@/lib/ui/undo-toast";
import type { Vendor } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

export function VendorsManager({
  title,
  description,
  vendors,
  expenseCounts,
  lineNames,
  canWrite,
  children,
}: {
  title: string;
  description: string;
  vendors: Vendor[];
  expenseCounts: Record<string, number>;
  /** Line names by id, for "Usually: Kitchen Supplies". */
  lineNames: Record<string, string>;
  canWrite: boolean;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<{ vendor: Vendor | null; key: number } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const active = vendors.filter((v) => v.isActive);
  const inactive = vendors.filter((v) => !v.isActive);
  const openEditor = (vendor: Vendor | null) => setEditing((e) => ({ vendor, key: (e?.key ?? 0) + 1 }));

  const setActive = async (vendor: Vendor, on: boolean) => {
    setBusy(vendor.id);
    const result = await setVendorActive({ vendorId: vendor.id, active: on });
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    router.refresh();
    if (!on) {
      undoToast(
        `${vendor.name} won't be suggested anymore. Past expenses keep their vendor.`,
        async () => {
          const undo = await setVendorActive({ vendorId: vendor.id, active: true });
          router.refresh();
          return undo.ok ? null : undo.error;
        },
        { undoneMessage: `${vendor.name} is back in your list.` },
      );
    } else {
      toast.success(`${vendor.name} is back in your list.`);
    }
  };

  const row = (vendor: Vendor) => {
    const count = expenseCounts[vendor.id] ?? 0;
    const usual = vendor.defaultAccountId ? lineNames[vendor.defaultAccountId] : null;
    const details = [
      count === 1 ? "1 expense" : `${count} expenses`,
      usual ? `Usually ${usual}` : null,
      vendor.email,
      vendor.phone,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <li key={vendor.id} className="flex flex-col gap-3 rounded-2xl px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4">
        <div className="min-w-0 flex-1">
          <p className={cn("truncate text-base font-semibold text-foreground", !vendor.isActive && "text-muted-foreground")}>
            {vendor.name}
          </p>
          <p className="truncate text-[15px] text-muted-foreground">{details}</p>
          {(vendor.is1099 || !vendor.isActive) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {!vendor.isActive && <StatusBadge tone="neutral">Not in use</StatusBadge>}
              {vendor.is1099 && <StatusBadge tone="ready">Gets a 1099</StatusBadge>}
            </div>
          )}
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2 sm:flex-nowrap">
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => openEditor(vendor)} disabled={busy === vendor.id}>
              <Pencil aria-hidden />
              Edit
            </Button>
            <Button
              variant="ghost"
              className="flex-1 sm:flex-none"
              onClick={() => setActive(vendor, !vendor.isActive)}
              disabled={busy === vendor.id}
            >
              {busy === vendor.id && <Loader2 className="animate-spin" aria-hidden />}
              {vendor.isActive ? "Stop suggesting" : "Use again"}
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <>
      <div className="flex flex-col gap-4">
        <BackToSpending />
        <SectionHeader
          title={title}
          description={description}
          action={
            canWrite ? (
              <Button size="lg" onClick={() => openEditor(null)}>
                <Plus aria-hidden />
                Add vendor
              </Button>
            ) : undefined
          }
        />
      </div>
      {children}
      {active.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No vendors yet"
          description="When you record an expense and type who was paid, they're added here. You can also add one now."
          action={
            canWrite ? (
              <Button onClick={() => openEditor(null)}>
                <Plus aria-hidden />
                Add vendor
              </Button>
            ) : undefined
          }
        />
      ) : (
        <List label="Vendors">{active.map(row)}</List>
      )}
      {inactive.length > 0 && (
        <section aria-labelledby="inactive-vendors" className="flex flex-col gap-4">
          <SubsectionHeader
            id="inactive-vendors"
            title="Not in use"
            description="Not suggested when you record an expense. Their past expenses stay as they are."
          />
          <List label="Vendors not in use">{inactive.map(row)}</List>
        </section>
      )}

      {canWrite && (
        <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
          {editing && <VendorForm key={editing.key} vendor={editing.vendor} onDone={() => setEditing(null)} />}
        </Dialog>
      )}
    </>
  );
}

function VendorForm({ vendor, onDone }: { vendor: Vendor | null; onDone: () => void }) {
  const router = useRouter();
  const formId = React.useId();
  const fid = (name: string) => `${formId}-${name}`;
  const [name, setName] = React.useState(vendor?.name ?? "");
  const [email, setEmail] = React.useState(vendor?.email ?? "");
  const [phone, setPhone] = React.useState(vendor?.phone ?? "");
  const [address, setAddress] = React.useState(vendor?.address ?? "");
  const [is1099, setIs1099] = React.useState(vendor?.is1099 ?? false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);

  const touch = <T,>(setter: (value: T) => void) => (value: T) => {
    setDirty(true);
    setter(value);
  };

  const requestClose = () => {
    if (pending) return false;
    if (!dirty) return;
    void confirmAction({
      title: vendor ? "Discard your changes?" : "Discard this vendor?",
      description: "What you typed hasn't been saved.",
      confirmLabel: vendor ? "Discard changes" : "Discard vendor",
      cancelLabel: "Keep editing",
      destructive: true,
    }).then((ok) => ok && onDone());
    return false;
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give the vendor a name.");
    setPending(true);
    const result = await saveVendor({ id: vendor?.id ?? null, name, email, phone, address, is1099 });
    setPending(false);
    if (!result.ok) return setError(result.error);
    toast.success(result.message);
    onDone();
    router.refresh();
  };

  return (
    <DialogContent aria-labelledby={fid("title")} onRequestClose={requestClose}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-auto flex-col">
        <DialogHeader className="pr-16">
          <DialogTitle id={fid("title")}>{vendor ? `Edit ${vendor.name}` : "Add vendor"}</DialogTitle>
          <DialogDescription>A person or company the church pays. Only the name is needed.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-auto space-y-5 overflow-y-auto px-6 py-5">
          <Field label="Name" htmlFor={fid("name")}>
            <Input id={fid("name")} maxLength={120} value={name} onChange={(e) => touch(setName)(e.target.value)} required />
          </Field>
          <Field label="Email (optional)" htmlFor={fid("email")}>
            <Input id={fid("email")} type="email" autoComplete="off" maxLength={200} value={email} onChange={(e) => touch(setEmail)(e.target.value)} />
          </Field>
          <Field label="Phone (optional)" htmlFor={fid("phone")}>
            <Input id={fid("phone")} type="tel" autoComplete="off" maxLength={40} value={phone} onChange={(e) => touch(setPhone)(e.target.value)} />
          </Field>
          <Field label="Mailing address (optional)" htmlFor={fid("address")}>
            <Textarea id={fid("address")} maxLength={500} className="min-h-[80px]" value={address} onChange={(e) => touch(setAddress)(e.target.value)} />
          </Field>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px]">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-primary"
              checked={is1099}
              onChange={(e) => touch(setIs1099)(e.target.checked)}
            />
            <span>
              <span className="block font-semibold">Gets a 1099</span>
              <span className="block text-sm text-muted-foreground">
                For people or businesses you report to the IRS each year, like a contract musician. Ask your accountant if you&apos;re not sure.
              </span>
            </span>
          </label>
          <FormError message={error} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={() => (requestClose() === false ? undefined : onDone())}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {vendor ? "Save changes" : "Add vendor"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
