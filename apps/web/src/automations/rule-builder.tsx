"use client";

import {
  type ActionType, type BoardShape, type ConditionOp, describeRule, EMAIL_NOT_SET_UP, isEmailAddress, REPLY_LABEL_FIELD, type TriggerType,
} from "@tuesday/core/automation-text";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Blank, TextBlank } from "./blank";
import {
  allowedActions, canAddAction, canAddCondition, type Draft, type DraftAction, type DraftCondition, type DraftTrigger, missingBlanks,
  newCondition, opNeedsValue, setLookupSource, setTriggerType, toRuleInput,
} from "./draft";
import {
  ACTION_LABELS, carryPreview, columnOf, columnOptions, decodeMailValue, decodeValue, encodeMailValue, encodeValue, formOptions, groupOptions, HOURS_OPTIONS,
  INTEREST_OPTIONS, isComparable, isSettable, LOOKUP_FIELD_OPTIONS, lookupFieldValue, lookupOpsFor, lookupSourceOptions, mailConditionFieldOptions, OP_LABELS,
  offsetOptions, opsFor, otherBoardOptions, personOptions, recipientOptions, REPEAT_OPTIONS, REPLY_OP_OPTIONS, REPLY_VALUE_OPTIONS, REPLY_VARIABLE_HINT,
  summaryPersonOptions, takesReplyVariables, targetGroupOptions, TRIGGER_OPTIONS, type ValueContext, valueOptions, WEEKDAY_OPTIONS,
} from "./options";
import { ValuesBlanks } from "./values-blanks";

interface Shared { board: BoardShape; missing: Set<string>; errors: Record<string, string>; emailEnabled: boolean; mailboxConnected: boolean }

/** "When ▢, and only if ▢, then ▢ and ▢": one sentence of pickers filled from the board. Save waits for every blank. */
export function RuleBuilder({ board, draft, onChange, fieldErrors, saving, webhookSecret, emailEnabled, mailboxConnected, onSave, onCancel }: {
  board: BoardShape; draft: Draft; onChange(draft: Draft): void; fieldErrors: Record<string, string>; saving: boolean;
  webhookSecret: string | null; emailEnabled: boolean; mailboxConnected: boolean; onSave(): void; onCancel(): void;
}) {
  const missing = new Set(missingBlanks(draft));
  const shared: Shared = { board, missing, errors: fieldErrors, emailEnabled, mailboxConnected };
  const complete = missing.size === 0;
  const setCondition = (i: number, next: DraftCondition) => onChange({ ...draft, conditions: draft.conditions.map((c, j) => (j === i ? next : c)) });
  const setAction = (i: number, next: DraftAction) => onChange({ ...draft, actions: draft.actions.map((a, j) => (j === i ? next : a)) });
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (complete) onSave(); }}>
      <label className="block max-w-xl space-y-1 text-sm">
        <span className="font-medium">Name (optional)</span>
        <Input value={draft.name} maxLength={200} placeholder="Name this rule (the list shows the sentence if empty)" onChange={(e) => onChange({ ...draft, name: e.target.value })} />
      </label>
      <div className="space-y-3">
        <div role="group" aria-label="Rule" className="space-y-1 rounded-lg border p-6 text-xl leading-[2.25]">
          <p>
            When{" "}
            <TriggerBlanks {...shared} trigger={draft.trigger} readsReply={draft.conditions.some((c) => c.field === REPLY_LABEL_FIELD)} onType={(type) => onChange(setTriggerType(draft, type))} onChange={(trigger) => onChange({ ...draft, trigger })}
              onLookup={(sourceId) => onChange(setLookupSource(draft, sourceId))} />
          </p>
          {draft.conditions.map((c, i) => (
            <p key={i} className="flex flex-wrap items-baseline gap-x-1">
              <span>{i === 0 ? "and only if" : "and"}</span>
              <ConditionBlanks {...shared} index={i} condition={c} trigger={draft.trigger} onChange={(next) => setCondition(i, next)} />
              <RemoveButton label={`Remove condition ${i + 1}`} onClick={() => onChange({ ...draft, conditions: draft.conditions.filter((_, j) => j !== i) })} />
            </p>
          ))}
          {draft.actions.map((a, i) => (
            <p key={i} className="flex flex-wrap items-baseline gap-x-1">
              <span>{i === 0 ? "then" : "and"}</span>
              <ActionBlanks {...shared} index={i} action={a} triggerType={draft.trigger.type} onChange={(next) => setAction(i, next)} />
              {draft.actions.length > 1 ? (
                <RemoveButton label={`Remove action ${i + 1}`} onClick={() => onChange({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })} />
              ) : null}
            </p>
          ))}
          {draft.trigger.type === "email_received" ? <p role="note" className="text-xs leading-5 text-muted-foreground">{REPLY_VARIABLE_HINT}</p> : null}
          {fieldErrors.conditions ? <p role="alert" className="text-xs leading-5 text-destructive">{fieldErrors.conditions}</p> : null}
          {fieldErrors.actions ? <p role="alert" className="text-xs leading-5 text-destructive">{fieldErrors.actions}</p> : null}
        </div>
        <div className="flex flex-wrap gap-1">
          <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" disabled={!canAddCondition(draft)} onClick={() => onChange({ ...draft, conditions: [...draft.conditions, newCondition(draft)] })}>
            and only if…
          </Button>
          <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" disabled={!canAddAction(draft)} onClick={() => onChange({ ...draft, actions: [...draft.actions, { type: null }] })}>
            and then…
          </Button>
        </div>
      </div>
      {complete ? (
        <p className="text-sm text-muted-foreground">
          This rule reads: <span role="status" aria-label="Sentence" className="text-foreground">{describeRule(toRuleInput(draft), board)}</span>
        </p>
      ) : null}
      {webhookSecret && draft.actions.some((a) => a.type === "webhook") ? (
        <p className="text-xs text-muted-foreground">
          Webhook signing secret: <code className="break-all">{webhookSecret}</code>. Each call carries X-Tuesday-Signature: sha256=, the HMAC of the body with this secret.
        </p>
      ) : null}
      <div className="sticky bottom-0 -mx-4 flex gap-2 border-t bg-background px-4 py-3 md:-mx-8 md:px-8">
        <Button type="submit" disabled={!complete || saving}>{saving ? "Saving…" : "Save rule"}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick(): void }) {
  return <Button type="button" size="icon-xs" variant="ghost" aria-label={label} onClick={onClick}><XIcon /></Button>;
}

/** Before saving: which columns carry over to the other board (same title and type), and which don't. */
function CarryNote({ board, boardId, mode }: { board: BoardShape; boardId: string; mode: "move" | "copy" }) {
  const preview = carryPreview(board, boardId, mode);
  if (!preview) return null;
  return (
    <span role="note" aria-label="Values that carry over" className="block text-xs text-muted-foreground">
      {preview.carried.length ? `Carries over: ${preview.carried.join(", ")}.` : "No columns carry over."}
      {preview.notCarried.length ? ` ${mode === "move" ? "Added as a comment" : "Not copied"}: ${preview.notCarried.join(", ")}.` : ""}
    </span>
  );
}

function ValueBlank({ board, label, columnId, value, context, op, allowAny, missing, error, onChange }: {
  board: BoardShape; label: string; columnId: string | undefined; value: unknown; context: ValueContext; op?: ConditionOp; allowAny?: boolean;
  missing?: boolean; error?: string; onChange(value: unknown): void;
}) {
  const col = columnOf(board, columnId);
  if (!col) return <Blank label={label} value="" options={[]} placeholder={allowAny ? "anything" : "value"} missing={!allowAny} disabled onChange={() => undefined} />;
  const raw = value === undefined ? "" : encodeValue(col, value);
  const change = (v: string) => onChange(v === "" ? undefined : decodeValue(col, v, context, op));
  const options = op === "contains" && col.type === "tags" ? null : valueOptions(col, board);
  if (options) {
    return (
      <Blank label={label} value={raw} options={allowAny ? [{ value: "", label: "anything" }, ...options] : options}
        placeholder={allowAny ? undefined : "value"} missing={missing} error={error} onChange={change} />
    );
  }
  const type = col.type === "date" && context === "value" ? "date" : col.type === "numbers" || col.type === "rating" ? "number" : "text";
  const placeholder = allowAny ? "anything" : col.type === "date" ? "YYYY-MM-DD or today" : "value";
  return <TextBlank label={label} type={type} value={raw} placeholder={placeholder} missing={missing} error={error} onChange={change} />;
}

/**
 * set_column under "a reply arrives on an item": text, link and Date columns are typed and can hold the reply's
 * variables ({reply.follow_up} into a Date column). Other columns pick their value as anywhere else.
 */
function ReplyValueBlank({ board, label, columnId, value, missing, error, onChange }: {
  board: BoardShape; label: string; columnId: string | undefined; value: unknown; missing?: boolean; error?: string; onChange(value: unknown): void;
}) {
  const col = columnOf(board, columnId);
  if (!col || !takesReplyVariables(col)) {
    return <ValueBlank board={board} label={label} columnId={columnId} value={value} context="value" missing={missing} error={error} onChange={onChange} />;
  }
  return (
    <TextBlank label={label} wide value={value === undefined ? "" : encodeMailValue(col, value)} missing={missing} error={error}
      placeholder={col.type === "date" ? "YYYY-MM-DD, today or {reply.follow_up}" : "value, can use {reply.reason}"}
      onChange={(v) => onChange(decodeMailValue(col, v))} />
  );
}

function TriggerBlanks({ board, missing, errors, mailboxConnected, trigger: t, readsReply, onType, onChange, onLookup }: Shared & {
  trigger: DraftTrigger; /** The rule has an "AI reads it as" condition, so only replies the AI read can pass. */ readsReply: boolean;
  onType(type: TriggerType): void; onChange(trigger: DraftTrigger): void; onLookup(sourceId: string): void;
}) {
  const set = (patch: Partial<DraftTrigger>) => onChange({ ...t, ...patch });
  const blank = (path: string) => ({ missing: missing.has(path), error: errors[path] });
  return (
    <>
      <Blank label="Trigger" value={t.type ?? ""} options={TRIGGER_OPTIONS} placeholder="something happens" {...blank("trigger.type")} onChange={(v) => onType(v as TriggerType)} />
      {t.type === "column_changed" ? (
        <>
          {": "}
          <Blank label="Trigger column" value={t.columnId ?? ""} options={columnOptions(board, isComparable)} placeholder="column" {...blank("trigger.columnId")}
            onChange={(columnId) => onChange({ type: "column_changed", columnId })} />
          {" changes to "}
          <ValueBlank board={board} label="Changes to" columnId={t.columnId} value={t.to} context="value" allowAny {...blank("trigger.to")} onChange={(to) => set({ to })} />
        </>
      ) : null}
      {t.type === "moved_to_group" ? (
        <>{" "}<Blank label="Trigger group" value={t.groupId ?? ""} options={groupOptions(board)} placeholder="group" {...blank("trigger.groupId")} onChange={(groupId) => set({ groupId })} /></>
      ) : null}
      {t.type === "item_created" && formOptions(board).length > 0 ? (
        <>
          {" "}
          <Blank label="Form" value={t.formId ?? ""} options={[{ value: "", label: "in any way" }, ...formOptions(board)]}
            onChange={(formId) => onChange({ type: "item_created", ...(formId ? { formId } : {}) })} />
        </>
      ) : null}
      {t.type === "moved_to_board" ? (
        <>
          {" "}
          <Blank label="From board" value={t.fromBoardId ?? ""}
            options={[{ value: "", label: "from any board" }, ...otherBoardOptions(board).map((o) => ({ value: o.value, label: `from ${o.label}` }))]}
            onChange={(fromBoardId) => onChange({ type: "moved_to_board", ...(fromBoardId ? { fromBoardId } : {}) })} />
        </>
      ) : null}
      {t.type === "email_from_unknown" ? (
        <>
          {" "}
          <Blank label="Lookup" value={t.lookupSourceId ?? ""} options={lookupSourceOptions(board)} error={errors["trigger.lookup.sourceId"]} onChange={onLookup} />
          {t.lookupSourceId ? null : (
            <span role="note" className="block text-xs text-muted-foreground">
              {readsReply ? "Without a lookup, the item is filled in from the email alone." : "Without a lookup, every new sender becomes an item, newsletters included."}
            </span>
          )}
          {mailboxConnected ? null : <span role="note" className="block text-xs text-destructive">Connect a mailbox to this board in Settings → Email</span>}
        </>
      ) : null}
      {t.type === "email_received" && !mailboxConnected ? (
        <span role="note" className="block text-xs text-destructive">Connect a mailbox to this board in Settings → Email</span>
      ) : null}
      {t.type === "date_arrives" ? (
        <>
          {": "}
          <Blank label="Trigger column" value={t.columnId ?? ""} options={columnOptions(board, (c) => c.type === "date")} placeholder="date column" {...blank("trigger.columnId")} onChange={(columnId) => set({ columnId })} />
          {", "}
          <Blank label="Days before or after" value={String(t.offsetDays ?? 0)} options={offsetOptions()} onChange={(v) => set({ offsetDays: Number(v) })} />
          {" at "}
          <TextBlank label="Time" type="time" value={t.time ?? ""} {...blank("trigger.time")} onChange={(time) => set({ time })} />
        </>
      ) : null}
      {t.type === "schedule" ? (
        <>
          {", "}
          <Blank label="Repeat" value={t.every ?? ""} options={REPEAT_OPTIONS} placeholder="how often" {...blank("trigger.every")} onChange={(v) => set({ every: v as DraftTrigger["every"] })} />
          {t.every === "week" ? (
            <span role="group" aria-label="Days" className="mx-1 inline-flex gap-0.5 align-baseline">
              {WEEKDAY_OPTIONS.map(({ day, name }) => {
                const on = (t.days ?? []).includes(day);
                return (
                  <button
                    key={day} type="button" aria-label={name} aria-pressed={on}
                    className={cn("rounded px-1 text-xs", on ? "bg-primary text-primary-foreground" : missing.has("trigger.days") ? "text-primary underline" : "text-muted-foreground")}
                    onClick={() => set({ days: on ? (t.days ?? []).filter((d) => d !== day) : [...(t.days ?? []), day] })}
                  >
                    {name.slice(0, 2)}
                  </button>
                );
              })}
            </span>
          ) : null}
          {t.every === "hours" ? (
            <>{" every "}<Blank label="Hours" value={t.hours ? String(t.hours) : ""} options={HOURS_OPTIONS} placeholder="hours" {...blank("trigger.hours")} onChange={(v) => set({ hours: Number(v) })} /></>
          ) : null}
          {t.every === "week" || t.every === "day" ? (
            <>{" at "}<TextBlank label="Time" type="time" value={t.time ?? ""} {...blank("trigger.time")} onChange={(time) => set({ time })} /></>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function ConditionBlanks({ board, missing, errors, index, condition: c, trigger, onChange }: Shared & {
  index: number; condition: DraftCondition; trigger: DraftTrigger; onChange(condition: DraftCondition): void;
}) {
  const n = index + 1;
  const blank = (field: string) => ({ missing: missing.has(`conditions.${index}.${field}`), error: errors[`conditions.${index}.${field}`] });
  const triggerType = trigger.type;
  // How the AI read the reply: "AI reads it as" [is / is not] [Engaged, Hot, …]. Offered only under the two email triggers.
  if ((triggerType === "email_from_unknown" || triggerType === "email_received") && c.field === REPLY_LABEL_FIELD) {
    return (
      <>
        <MailFieldBlank board={board} index={index} condition={c} trigger={trigger} missing={missing} errors={errors} onChange={onChange} />
        <Blank label={`Condition ${n} operator`} value={c.op ?? ""} options={REPLY_OP_OPTIONS} placeholder="is…" {...blank("op")}
          onChange={(op) => onChange({ ...c, op: op as ConditionOp })} />
        <Blank label={`Condition ${n} value`} value={typeof c.value === "string" ? c.value : ""} options={REPLY_VALUE_OPTIONS} placeholder="Engaged…"
          {...blank("value")} onChange={(value) => onChange({ ...c, value })} />
      </>
    );
  }
  if (triggerType === "email_from_unknown") {
    const field = c.field ?? "";
    const known = field === "" || LOOKUP_FIELD_OPTIONS.some((o) => o.value === field);
    return (
      <>
        <MailFieldBlank board={board} index={index} condition={c} trigger={trigger} missing={missing} errors={errors} onChange={onChange}
          extra={known ? undefined : { value: field, label: `the lookup's ${field.replace(/^lookup\./, "")}`, group: "Lookup" }} />
        <Blank label={`Condition ${n} operator`} value={c.op ?? ""} options={lookupOpsFor(c.field).map((op) => ({ value: op, label: OP_LABELS[op] }))} placeholder="is…" disabled={!c.field}
          {...blank("op")} onChange={(op) => onChange({ field: c.field, op: op as ConditionOp })} />
        {opNeedsValue(c.op) ? (
          c.field === "lookup.interest"
            ? <Blank label={`Condition ${n} value`} value={typeof c.value === "string" ? c.value : ""} options={INTEREST_OPTIONS} placeholder="value" {...blank("value")} onChange={(value) => onChange({ ...c, value })} />
            : <TextBlank label={`Condition ${n} value`} value={typeof c.value === "string" ? c.value : ""} placeholder="value" {...blank("value")} onChange={(value) => onChange({ ...c, value: value === "" ? undefined : value })} />
        ) : null}
      </>
    );
  }
  const col = columnOf(board, c.columnId);
  const ops = col ? opsFor(col.type) : [];
  return (
    <>
      {triggerType === "email_received"
        ? <MailFieldBlank board={board} index={index} condition={c} trigger={trigger} missing={missing} errors={errors} onChange={onChange} />
        : <Blank label={`Condition ${n} column`} value={c.columnId ?? ""} options={columnOptions(board, isComparable)} placeholder="column" {...blank("columnId")} onChange={(columnId) => onChange({ columnId })} />}
      <Blank label={`Condition ${n} operator`} value={c.op ?? ""} options={ops.map((op) => ({ value: op, label: OP_LABELS[op] }))} placeholder="is…" disabled={!col}
        {...blank("op")} onChange={(op) => onChange({ columnId: c.columnId, op: op as ConditionOp })} />
      {opNeedsValue(c.op) ? (
        <ValueBlank board={board} label={`Condition ${n} value`} columnId={c.columnId} value={c.value} context="condition" op={c.op} {...blank("value")} onChange={(value) => onChange({ ...c, value })} />
      ) : null}
    </>
  );
}

/**
 * An email rule's condition line starts with what it looks at: "AI reads it as", then the lookup's fields (an email from
 * someone new, with a lookup) or the item's columns (a reply on an item). Picking the AI starts the line as "is".
 */
function MailFieldBlank({ board, index, condition: c, trigger, missing, errors, extra, onChange }: Pick<Shared, "board" | "missing" | "errors"> & {
  index: number; condition: DraftCondition; trigger: DraftTrigger; extra?: { value: string; label: string; group: string }; onChange(condition: DraftCondition): void;
}) {
  const n = index + 1;
  const onItem = trigger.type === "email_received";
  const path = (f: string) => `conditions.${index}.${f}`;
  const value = c.field ?? c.columnId ?? "";
  const options = mailConditionFieldOptions(board, onItem ? "email_received" : "email_from_unknown", !!trigger.lookupSourceId);
  const lookupTyping = !onItem && !!trigger.lookupSourceId;
  return (
    <Blank
      label={`Condition ${n} field`} value={value} options={extra ? [...options, extra] : options}
      placeholder={onItem ? "AI reads it as, or a column" : lookupTyping ? "AI reads it as, or the lookup's…" : "AI reads it as"}
      missing={missing.has(path("field")) || missing.has(path("columnId"))} error={errors[path("field")] ?? errors[path("columnId")]}
      {...(lookupTyping ? {
        custom: { label: (q: string) => `the lookup's ${q}`, valid: (q: string) => /^[\w .-]{1,60}$/.test(q.trim()) },
        searchPlaceholder: "Search, or type a field of your lookup",
      } : {})}
      onChange={(v) => {
        if (v === REPLY_LABEL_FIELD) onChange({ field: REPLY_LABEL_FIELD, op: "is" });
        else if (onItem) onChange({ columnId: v });
        else onChange({ field: lookupFieldValue(v) });
      }}
    />
  );
}

function ActionBlanks({ board, missing, errors, emailEnabled, mailboxConnected, index, action: a, triggerType, onChange }: Shared & {
  index: number; action: DraftAction; triggerType: TriggerType | null; onChange(action: DraftAction): void;
}) {
  const n = index + 1;
  const p = `actions.${index}`;
  const blank = (field: string) => ({ missing: missing.has(`${p}.${field}`), error: errors[`${p}.${field}`] });
  const set = (patch: Partial<DraftAction>) => onChange({ ...a, ...patch });
  const mail = triggerType === "email_from_unknown";
  const types = allowedActions(triggerType).map((t) => ({ value: t, label: ACTION_LABELS[t] }));
  const group = <Blank label={`Action ${n} group`} value={a.groupId ?? ""} options={groupOptions(board)} placeholder="group" {...blank("groupId")} onChange={(groupId) => set({ groupId })} />;
  return (
    <>
      <Blank label={`Action ${n}`} value={a.type ?? ""} options={types} placeholder="do something" {...blank("type")} onChange={(type) => onChange({ type: type as ActionType })} />
      {a.type === "set_column" ? (
        <>
          {": "}
          <Blank label={`Action ${n} column`} value={a.columnId ?? ""} options={columnOptions(board, isSettable)} placeholder="column" {...blank("columnId")} onChange={(columnId) => onChange({ type: "set_column", columnId })} />
          {" to "}
          {triggerType === "email_received"
            ? <ReplyValueBlank board={board} label={`Action ${n} value`} columnId={a.columnId} value={a.value} {...blank("value")} onChange={(value) => set({ value })} />
            : <ValueBlank board={board} label={`Action ${n} value`} columnId={a.columnId} value={a.value} context="value" {...blank("value")} onChange={(value) => set({ value })} />}
        </>
      ) : null}
      {a.type === "move_to_group" ? <>{": "}{group}</> : null}
      {a.type === "assign_person" ? (
        <>
          {": "}
          <Blank label={`Action ${n} person`} value={a.person ?? ""} options={personOptions(board, { creator: true, columns: false })} placeholder="person" {...blank("person")} onChange={(person) => set({ person })} />
          {" in "}
          <Blank label={`Action ${n} column`} value={a.columnId ?? ""} options={columnOptions(board, (c) => c.type === "people")} placeholder="People column" {...blank("columnId")} onChange={(columnId) => set({ columnId })} />
        </>
      ) : null}
      {a.type === "create_item" ? (
        <>
          {": "}
          <TextBlank label={`Action ${n} name`} wide={mail} value={a.name ?? ""} placeholder={mail ? "item name, can use {lookup.company}" : "item name"} {...blank("name")} onChange={(name) => set({ name })} />
          {mail ? null : (
            <>
              {" on "}
              <Blank label={`Action ${n} board`} value={a.boardId ?? ""} options={[{ value: "", label: "this board" }, ...otherBoardOptions(board)]}
                onChange={(boardId) => onChange({ type: "create_item", name: a.name, ...(boardId ? { boardId } : {}) })} />
            </>
          )}
          {" in "}
          <Blank label={`Action ${n} group`} value={a.groupId ?? ""} options={a.boardId ? targetGroupOptions(board, a.boardId) : groupOptions(board)}
            placeholder="group" {...blank("groupId")} onChange={(groupId) => set({ groupId })} />
          {a.boardId && triggerType !== "schedule" ? (
            <label className="ml-1 inline-flex items-center gap-1 text-xs">
              <input type="checkbox" aria-label={`Action ${n} copy values`} checked={a.copyValues === true}
                onChange={(e) => set({ copyValues: e.target.checked ? true : undefined })} />
              with this item's values
            </label>
          ) : null}
          {a.boardId && a.copyValues ? <CarryNote board={board} boardId={a.boardId} mode="copy" /> : null}
          {mail ? <ValuesBlanks board={board} scope="item" label={`Action ${n}`} values={a.values} error={errors[`${p}.values`]} onChange={(values) => set({ values })} /> : null}
        </>
      ) : null}
      {a.type === "create_subitem" ? (
        <>
          {": "}
          <TextBlank label={`Action ${n} name`} wide={mail} value={a.name ?? ""} placeholder={mail ? "subitem name, can use {lookup.name}" : "subitem name"} {...blank("name")} onChange={(name) => set({ name })} />
          {mail ? <ValuesBlanks board={board} scope="subitem" label={`Action ${n}`} values={a.values} error={errors[`${p}.values`]} onChange={(values) => set({ values })} /> : null}
        </>
      ) : null}
      {a.type === "post_comment" ? (
        <>{": "}<TextBlank label={`Action ${n} comment`} wide value={a.body ?? ""} placeholder="comment, can use {item}" {...blank("body")} onChange={(body) => set({ body })} /></>
      ) : null}
      {a.type === "notify" ? (
        <>
          {": "}
          <Blank label={`Action ${n} person`} value={a.person ?? ""} options={personOptions(board, { creator: false, columns: triggerType !== "schedule" })} placeholder="someone" {...blank("person")} onChange={(person) => set({ person })} />
          {" with "}
          <TextBlank label={`Action ${n} message`} wide value={a.message ?? ""} placeholder={mail ? "message, {item} is the new item" : "message, can use {item}"} {...blank("message")} onChange={(message) => set({ message })} />
        </>
      ) : null}
      {a.type === "webhook" ? (
        <>{": "}<TextBlank label={`Action ${n} webhook URL`} type="url" wide value={a.url ?? ""} placeholder="https://" {...blank("url")} onChange={(url) => set({ url })} /></>
      ) : null}
      {a.type === "send_email" ? (
        <>
          {": "}
          <Blank label={`Action ${n} recipient`} value={a.to ?? ""} options={recipientOptions(board, { columns: triggerType !== "schedule" })}
            placeholder="someone" custom={{ label: (q) => `Send to ${q}`, valid: isEmailAddress }} searchPlaceholder="Search, or type an email address"
            {...blank("to")} onChange={(to) => set({ to })} />
          {" with the subject "}
          <TextBlank label={`Action ${n} subject`} wide value={a.subject ?? ""} placeholder="subject, can use {item}" {...blank("subject")} onChange={(subject) => set({ subject })} />
          <span className="block w-full">
            <Textarea
              aria-label={`Action ${n} email body`} rows={4} value={a.body ?? ""} aria-invalid={errors[`${p}.body`] ? true : undefined}
              placeholder="The email, in markdown. Use {item}, {board} or any {Column title}."
              className={cn("mt-1 text-sm", missing.has(`${p}.body`) && "border-primary")} onChange={(e) => set({ body: e.target.value })}
            />
            {errors[`${p}.body`] ? <span role="alert" className="text-xs text-destructive">{errors[`${p}.body`]}</span> : null}
            {!emailEnabled ? <span role="note" className="block text-xs text-destructive">{EMAIL_NOT_SET_UP}</span> : null}
          </span>
        </>
      ) : null}
      {a.type === "move_to_board" ? (
        <>
          {": "}
          <Blank label={`Action ${n} board`} value={a.boardId ?? ""} options={otherBoardOptions(board)} placeholder="board" {...blank("boardId")}
            onChange={(boardId) => onChange({ type: "move_to_board", boardId })} />
          {", in "}
          <Blank label={`Action ${n} group`} value={a.groupId ?? ""} options={targetGroupOptions(board, a.boardId)} placeholder="group" disabled={!a.boardId}
            {...blank("groupId")} onChange={(groupId) => set({ groupId })} />
          {a.boardId ? <CarryNote board={board} boardId={a.boardId} mode="move" /> : null}
        </>
      ) : null}
      {a.type === "reply_summary" ? (
        <>
          {" "}
          <Blank label={`Action ${n} person`} value={a.person ?? ""} options={summaryPersonOptions(board)} placeholder="someone" {...blank("person")} onChange={(person) => set({ person })} />
          {mailboxConnected ? null : <span role="note" className="block text-xs text-destructive">Connect a mailbox to this board in Settings → Email</span>}
        </>
      ) : null}
      {!mail && errors[`${p}.values`] ? <span role="alert" className="text-xs text-destructive">{errors[`${p}.values`]}</span> : null}
    </>
  );
}
