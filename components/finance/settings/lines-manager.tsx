"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, FolderPlus, Pencil, Plus, Power, Trash2 } from "lucide-react";

import {
  addCategory,
  addLine,
  deleteAccount,
  moveAccount,
  setAccountActive,
  updateAccount,
} from "@/app/dashboard/finance/settings/actions";
import { Field } from "@/components/finance/fields";
import { GroupLabel, PanelHeader } from "@/components/finance/settings/panel";
import { BALANCE_SHEET_COPY, PANEL_COPY } from "@/components/finance/settings/sections";
import { deactivateBlock, reactivateBlock, siblingsOf } from "@/components/finance/settings/rules";
import { useSettingsAction } from "@/components/finance/settings/use-settings-action";
import { AdvancedSection } from "@/components/ui/advanced-section";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusBadge } from "@/components/ui/status-badge";
import type { AccountType } from "@/lib/finance/chart";
import type { Account } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

const TYPE_GROUPS: { type: AccountType; label: string }[] = [
  { type: "income", label: "Income" },
  { type: "expense", label: "Expenses" },
];

const BALANCE_GROUPS: { type: AccountType; label: string }[] = [
  { type: "asset", label: "Bank & cash" },
  { type: "liability", label: "Money the church owes" },
  { type: "net_assets", label: "Net assets" },
];

type DialogState =
  | { kind: "edit"; accountId: string }
  | { kind: "add-line"; parentId: string }
  | { kind: "add-category" }
  | null;

function kindWord(account: Pick<Account, "isCategory">) {
  return account.isCategory ? "category" : "line";
}

export function LinesManager({ accounts, canWrite }: { accounts: Account[]; canWrite: boolean }) {
  const [dialog, setDialog] = useState<DialogState>(null);

  const categoriesOf = (type: AccountType) =>
    accounts
      .filter((a) => a.type === type && !a.parentId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  const renderGroup = (type: AccountType, label: string) => {
    const categories = categoriesOf(type);
    if (categories.length === 0) return null;
    return (
      <section key={type} className="flex flex-col gap-3" aria-label={label}>
        <GroupLabel>{label}</GroupLabel>
        {categories.map((category) => (
          <CategoryCard
            key={category.id}
            category={category}
            lines={siblingsOfParent(category.id, accounts)}
            canWrite={canWrite}
            onEdit={(accountId) => setDialog({ kind: "edit", accountId })}
            onAddLine={() => setDialog({ kind: "add-line", parentId: category.id })}
          />
        ))}
      </section>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <PanelHeader
        title={PANEL_COPY.lines.title}
        description={PANEL_COPY.lines.description}
        action={
          canWrite ? (
            <Button size="lg" onClick={() => setDialog({ kind: "add-category" })}>
              <FolderPlus aria-hidden />
              Add a category
            </Button>
          ) : undefined
        }
      />
      {TYPE_GROUPS.map((group) => renderGroup(group.type, group.label))}
      <AdvancedSection title={BALANCE_SHEET_COPY.title} description={BALANCE_SHEET_COPY.description}>
        <div className="flex flex-col gap-6">{BALANCE_GROUPS.map((group) => renderGroup(group.type, group.label))}</div>
      </AdvancedSection>
      {canWrite && dialog?.kind === "edit" && (
        <EditAccountDialog accountId={dialog.accountId} accounts={accounts} onClose={() => setDialog(null)} />
      )}
      {canWrite && dialog?.kind === "add-line" && (
        <AddLineDialog
          parent={accounts.find((a) => a.id === dialog.parentId) ?? null}
          onClose={() => setDialog(null)}
        />
      )}
      {canWrite && dialog?.kind === "add-category" && <AddCategoryDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function siblingsOfParent(parentId: string, accounts: Account[]): Account[] {
  return accounts
    .filter((a) => a.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

function AccountName({ account }: { account: Account }) {
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="truncate">{account.name}</span>
      {account.code && (
        <span className="shrink-0 text-sm font-normal tabular-nums text-muted-foreground">{account.code}</span>
      )}
    </span>
  );
}

function AccountBadges({ account }: { account: Account }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {account.systemKey && <StatusBadge tone="neutral">Automatic</StatusBadge>}
      {!account.isActive && <StatusBadge tone="neutral">Off</StatusBadge>}
    </span>
  );
}

function CategoryCard({
  category,
  lines,
  canWrite,
  onEdit,
  onAddLine,
}: {
  category: Account;
  lines: Account[];
  canWrite: boolean;
  onEdit: (accountId: string) => void;
  onAddLine: () => void;
}) {
  return (
    <Card className={cn("overflow-hidden", !category.isActive && "opacity-80")}>
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <h5 className="min-w-0 text-base font-semibold text-foreground">
            <AccountName account={category} />
          </h5>
          <AccountBadges account={category} />
        </div>
        {canWrite && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {category.isActive && (
              <Button variant="outline" size="sm" onClick={onAddLine} aria-label={`Add a line to ${category.name}`}>
                <Plus aria-hidden />
                Add line
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => onEdit(category.id)} aria-label={`Edit the ${category.name} category`}>
              <Pencil aria-hidden />
              Edit
            </Button>
          </div>
        )}
      </div>
      {lines.length === 0 ? (
        <p className="px-4 py-4 text-[15px] text-muted-foreground sm:px-5">No lines yet.</p>
      ) : (
        <ul className="divide-y divide-border" aria-label={`Lines in ${category.name}`}>
          {lines.map((line) => (
            <li
              key={line.id}
              className={cn(
                "flex min-h-[52px] items-center gap-3 px-4 py-2 sm:px-5",
                !line.isActive && "text-muted-foreground",
              )}
            >
              <span className="min-w-0 flex-1 text-[15px] font-medium text-foreground">
                <AccountName account={line} />
              </span>
              <AccountBadges account={line} />
              {canWrite && (
                <Button variant="ghost" size="sm" onClick={() => onEdit(line.id)} aria-label={`Edit ${line.name}`}>
                  <Pencil aria-hidden />
                  Edit
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function NameAndCode({
  idPrefix,
  name,
  code,
  onName,
  onCode,
  error,
  what,
}: {
  idPrefix: string;
  name: string;
  code: string;
  onName: (value: string) => void;
  onCode: (value: string) => void;
  error?: string;
  what: string;
}) {
  return (
    <>
      <Field label="Name" htmlFor={`${idPrefix}-name`} error={error}>
        <Input
          id={`${idPrefix}-name`}
          value={name}
          maxLength={80}
          autoComplete="off"
          onChange={(event) => onName(event.target.value)}
        />
      </Field>
      <Field
        label="Code (optional)"
        htmlFor={`${idPrefix}-code`}
        help={`A number your accountant may use for this ${what}, like 6100. Up to 12 characters.`}
      >
        <Input
          id={`${idPrefix}-code`}
          value={code}
          maxLength={12}
          autoComplete="off"
          className="max-w-48"
          onChange={(event) => onCode(event.target.value)}
        />
      </Field>
    </>
  );
}

function EditAccountDialog({
  accountId,
  accounts,
  onClose,
}: {
  accountId: string;
  accounts: Account[];
  onClose: () => void;
}) {
  const account = accounts.find((a) => a.id === accountId) ?? null;
  const { pending, run } = useSettingsAction();
  const [name, setName] = useState(account?.name ?? "");
  const [code, setCode] = useState(account?.code ?? "");
  const [error, setError] = useState<string | undefined>();

  if (!account) return null;
  const word = kindWord(account);
  const siblings = siblingsOf(account, accounts);
  const position = siblings.findIndex((a) => a.id === account.id);
  const offBlock = account.isActive ? deactivateBlock(account, accounts) : reactivateBlock(account, accounts);
  const hasLines = accounts.some((a) => a.parentId === account.id);
  const mayDelete = !account.systemKey && !(account.isCategory && hasLines);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean) {
      setError(`Give the ${word} a name.`);
      return;
    }
    setError(undefined);
    const message = clean !== account.name ? `${account.name} is now called ${clean}.` : `${clean} saved.`;
    const ok = await run(() => updateAccount(account.id, { name: clean, code: code.trim() || null }), message);
    if (ok) onClose();
  };

  const move = (direction: "up" | "down") =>
    run(() => moveAccount(account.id, direction), `${account.name} moved ${direction}.`);

  const toggle = async () => {
    const ok = await run(
      () => setAccountActive(account.id, !account.isActive),
      account.isActive
        ? `${account.name} is turned off. Its history stays in your reports.`
        : `${account.name} is on again.`,
    );
    if (ok) onClose();
  };

  const remove = async () => {
    const confirmed = await confirmAction({
      title: `Delete ${account.name}?`,
      description: `This removes the ${word} for good. FaithForm checks first, and only deletes it if nothing has ever been recorded, budgeted or billed to it.`,
      confirmLabel: `Delete ${word}`,
      destructive: true,
    });
    if (!confirmed) return;
    const ok = await run(() => deleteAccount(account.id), `${account.name} deleted.`);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <form onSubmit={save} className="flex min-h-0 flex-auto flex-col" noValidate>
          <DialogHeader>
            <DialogTitle>{`Edit ${account.name}`}</DialogTitle>
            <DialogDescription>
              {account.isCategory
                ? "Renaming a category keeps every line and amount in it."
                : "Renaming a line keeps everything already recorded to it."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-auto flex-col gap-6 overflow-y-auto px-6 py-5">
            <NameAndCode
              idPrefix="account-edit"
              name={name}
              code={code}
              onName={setName}
              onCode={setCode}
              error={error}
              what={word}
            />
            {siblings.length > 1 && (
              <div className="flex flex-col gap-2">
                <p className="text-[15px] font-semibold text-foreground">Order</p>
                <p className="text-sm text-muted-foreground">
                  {`Number ${position + 1} of ${siblings.length}. Reports list ${account.isCategory ? "categories" : "lines"} in this order.`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending || position <= 0}
                    onClick={() => move("up")}
                  >
                    <ArrowUp aria-hidden />
                    Move up
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending || position >= siblings.length - 1}
                    onClick={() => move("down")}
                  >
                    <ArrowDown aria-hidden />
                    Move down
                  </Button>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
              <p className="text-[15px] font-semibold text-foreground">
                {account.isActive ? `Turn off this ${word}` : `Turn this ${word} back on`}
              </p>
              <p className="text-sm text-muted-foreground">
                {offBlock ??
                  (account.isActive
                    ? `It won't be offered for new gifts, spending or budgets. Everything already recorded stays in your reports.`
                    : `It will be offered again for new gifts, spending and budgets.`)}
              </p>
              {!offBlock && (
                <Button type="button" variant="outline" size="sm" className="self-start" disabled={pending} onClick={toggle}>
                  <Power aria-hidden />
                  {account.isActive ? `Turn off ${word}` : `Turn on ${word}`}
                </Button>
              )}
            </div>
            {mayDelete && (
              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <p className="text-[15px] font-semibold text-foreground">{`Delete this ${word}`}</p>
                <p className="text-sm text-muted-foreground">
                  Only for a {word} added by mistake. Once anything is recorded to it, turn it off instead.
                </p>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="self-start"
                  disabled={pending}
                  onClick={remove}
                >
                  <Trash2 aria-hidden />
                  {`Delete ${word}`}
                </Button>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddLineDialog({ parent, onClose }: { parent: Account | null; onClose: () => void }) {
  const { pending, run } = useSettingsAction();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | undefined>();
  if (!parent) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean) {
      setError("Give the line a name.");
      return;
    }
    setError(undefined);
    const ok = await run(
      () => addLine({ parentId: parent.id, name: clean, code: code.trim() || null }),
      `${clean} added to ${parent.name}.`,
    );
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex min-h-0 flex-auto flex-col" noValidate>
          <DialogHeader>
            <DialogTitle>{`Add a line to ${parent.name}`}</DialogTitle>
            <DialogDescription>It goes at the end of the category. You can move it after.</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-auto flex-col gap-6 overflow-y-auto px-6 py-5">
            <NameAndCode
              idPrefix="line-add"
              name={name}
              code={code}
              onName={setName}
              onCode={setCode}
              error={error}
              what="line"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add line"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddCategoryDialog({ onClose }: { onClose: () => void }) {
  const { pending, run } = useSettingsAction();
  const [type, setType] = useState<"income" | "expense">("expense");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | undefined>();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean) {
      setError("Give the category a name.");
      return;
    }
    setError(undefined);
    const ok = await run(
      () => addCategory({ type, name: clean, code: code.trim() || null }),
      `${clean} added to ${type === "income" ? "Income" : "Expenses"}. Add its lines next.`,
    );
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex min-h-0 flex-auto flex-col" noValidate>
          <DialogHeader>
            <DialogTitle>Add a category</DialogTitle>
            <DialogDescription>A category groups lines. Amounts are recorded to its lines, not the category.</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-auto flex-col gap-6 overflow-y-auto px-6 py-5">
            <div className="flex flex-col gap-2">
              <p className="text-[15px] font-semibold text-foreground">Kind</p>
              <SegmentedControl
                label="Kind of category"
                value={type}
                options={[
                  { value: "expense", label: "Expenses" },
                  { value: "income", label: "Income" },
                ]}
                onChange={setType}
              />
            </div>
            <NameAndCode
              idPrefix="category-add"
              name={name}
              code={code}
              onName={setName}
              onCode={setCode}
              error={error}
              what="category"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
