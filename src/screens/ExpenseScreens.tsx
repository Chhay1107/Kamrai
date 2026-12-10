import React, { useMemo, useState } from 'react';
import {
  Buildings,
  Car,
  DotsThreeCircle,
  Info,
  Lightning,
  Package,
  PencilSimple,
  Plus,
  Receipt,
  Trash,
} from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import type { Expense, ExpenseCategory } from '../types/kamrai';
import {
  formatDateHeading,
  formatMoney,
  getOffsetDateKey,
  parseMoneyInputToUsd,
  roundCents,
  usdToInputValue,
} from '../utils/calculations';
import {
  BottomSheet,
  Button,
  ConfirmDialog,
  EmptyState,
  FormField,
  TopHeader,
} from '../components/ui';

const EXPENSE_CATEGORIES: { id: ExpenseCategory; Icon: React.ElementType }[] = [
  { id: 'transportation', Icon: Car },
  { id: 'rent', Icon: Buildings },
  { id: 'electricity', Icon: Lightning },
  { id: 'packaging', Icon: Package },
  { id: 'other', Icon: DotsThreeCircle },
];

/* ---------------- SCREEN 15: ADD EXPENSE ---------------- */
export const AddExpenseScreen: React.FC = () => {
  const { shop, addExpense, goBack, navigate } = useApp();
  const labels = t(shop.language);

  const [amountRaw, setAmountRaw] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('transportation');
  const [date, setDate] = useState(() => getOffsetDateKey(0));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amountUsd = parseMoneyInputToUsd(amountRaw, shop.currency, shop.exchangeRate);
    if (amountUsd <= 0) {
      setError(shop.language === 'km' ? 'សូមបញ្ចូលទឹកប្រាក់ចំណាយ' : 'Please enter a valid expense amount');
      return;
    }

    addExpense({
      amount: roundCents(amountUsd),
      category,
      date,
      note: note.trim() || undefined,
    });
    goBack();
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader
        title={labels.addExpenseTitle}
        onBack={goBack}
        rightSlot={
          <button
            type="button"
            onClick={() => navigate('expense-history')}
            className="pressable px-2.5 py-1.5 rounded-lg text-[13px] font-semibold text-[#15803D]"
          >
            {labels.expenseHistoryTitle}
          </button>
        }
      />

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        <FormField
          label={labels.expenseAmountLabel}
          prefix={shop.currency === 'USD' ? '$' : '៛'}
          type="number"
          step={shop.currency === 'USD' ? '0.05' : '100'}
          min="0"
          placeholder={shop.currency === 'USD' ? '2.00' : '8000'}
          value={amountRaw}
          onChange={(e) => {
            setAmountRaw(e.target.value);
            if (error) setError('');
          }}
          error={error}
          className="text-[20px] font-extrabold tabular-nums"
          autoFocus
        />

        <div className="space-y-2">
          <p className="text-[14px] font-semibold text-[#17211B]">{labels.expenseCategoryLabel}</p>
          <div className="grid grid-cols-2 gap-2">
            {EXPENSE_CATEGORIES.map(({ id, Icon }) => {
              const selected = category === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCategory(id)}
                  className={`pressable min-h-[52px] px-3 py-2 rounded-xl border flex items-center gap-2.5 text-left ${
                    selected
                      ? 'bg-[#DCFCE7]/60 border-[#15803D] text-[#14532D]'
                      : 'bg-white border-[#E2E8F0] text-[#17211B]'
                  }`}
                >
                  <Icon
                    size={20}
                    weight={selected ? 'fill' : 'regular'}
                    className={selected ? 'text-[#15803D]' : 'text-[#64748B]'}
                  />
                  <span className="text-[13px] font-semibold">{labels.expenseCategories[id]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <FormField
          label={labels.expenseDateLabel}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />

        <FormField
          label={labels.expenseNoteLabel}
          placeholder={labels.expenseNotePlaceholder}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        {/* Distinct from product costs tip */}
        <div className="rounded-xl bg-[#E0F2FE]/60 border border-[#BAE6FD] p-3.5 flex items-start gap-2.5">
          <Info size={18} weight="fill" className="text-[#0369A1] shrink-0 mt-0.5" />
          <p className="text-[12px] text-[#075985] leading-relaxed font-medium">
            {labels.expenseDistinctTip}
          </p>
        </div>

        <div className="pt-2 pb-4">
          <Button type="submit">{labels.saveExpense}</Button>
        </div>
      </form>
    </div>
  );
};

/* ---------------- SCREEN 16: EXPENSE HISTORY ---------------- */
export const ExpenseHistoryScreen: React.FC = () => {
  const { shop, expenses, updateExpense, deleteExpense, navigate, goBack } = useApp();
  const labels = t(shop.language);

  const [editing, setEditing] = useState<Expense | null>(null);
  const [editAmountRaw, setEditAmountRaw] = useState('');
  const [editCategory, setEditCategory] = useState<ExpenseCategory>('other');
  const [editNote, setEditNote] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);

  const totalAll = roundCents(expenses.reduce((s, e) => s + e.amount, 0));

  const grouped = useMemo(() => {
    const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date));
    const map = new Map<string, { items: Expense[]; dailyTotal: number }>();
    for (const exp of sorted) {
      const entry = map.get(exp.date) || { items: [], dailyTotal: 0 };
      entry.items.push(exp);
      entry.dailyTotal = roundCents(entry.dailyTotal + exp.amount);
      map.set(exp.date, entry);
    }
    return Array.from(map.entries());
  }, [expenses]);

  const startEdit = (exp: Expense) => {
    setEditing(exp);
    setEditAmountRaw(usdToInputValue(exp.amount, shop.currency, shop.exchangeRate));
    setEditCategory(exp.category);
    setEditNote(exp.note || '');
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const usd = parseMoneyInputToUsd(editAmountRaw, shop.currency, shop.exchangeRate);
    if (usd <= 0) return;
    updateExpense(editing.id, {
      amount: roundCents(usd),
      category: editCategory,
      note: editNote.trim() || undefined,
    });
    setEditing(null);
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden relative">
      <TopHeader
        title={labels.expenseHistoryTitle}
        onBack={goBack}
        rightSlot={
          <Button fullWidth={false} size="md" onClick={() => navigate('add-expense')}>
            <Plus size={16} weight="bold" />
            <span>{labels.addExpense}</span>
          </Button>
        }
      />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        <section className="card-elevated rounded-2xl p-4 flex items-center justify-between">
          <span className="text-[14px] font-semibold text-[#64748B]">{labels.totalExpensesLabel}</span>
          <span className="text-[22px] font-extrabold text-[#17211B] tabular-nums">
            {formatMoney(totalAll, shop.currency, shop.exchangeRate)}
          </span>
        </section>

        {grouped.length === 0 ? (
          <EmptyState
            icon={<Receipt size={24} />}
            title={labels.noExpensesYet}
            description={labels.noExpensesYetDesc}
            action={
              <Button fullWidth={false} className="px-5" onClick={() => navigate('add-expense')}>
                {labels.addExpense}
              </Button>
            }
          />
        ) : (
          grouped.map(([dateKey, group]) => (
            <section key={dateKey} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-[13px] font-bold text-[#64748B]">
                  {formatDateHeading(dateKey, shop.language)}
                </h2>
                <span className="text-[13px] font-bold text-[#17211B] tabular-nums">
                  {formatMoney(group.dailyTotal, shop.currency, shop.exchangeRate)}
                </span>
              </div>

              <div className="card-elevated rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden">
                {group.items.map((exp) => {
                  const CatEntry =
                    EXPENSE_CATEGORIES.find((c) => c.id === exp.category) || EXPENSE_CATEGORIES[4];
                  const Icon = CatEntry.Icon;
                  return (
                    <div key={exp.id} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#FEF3C7] text-[#D97706] flex items-center justify-center shrink-0">
                          <Icon size={20} weight="fill" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[14px] font-bold text-[#17211B]">
                            {labels.expenseCategories[exp.category]}
                          </p>
                          {exp.note && (
                            <p className="text-[12px] text-[#64748B] truncate">{exp.note}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[15px] font-bold text-[#17211B] tabular-nums mr-1">
                          {formatMoney(exp.amount, shop.currency, shop.exchangeRate)}
                        </span>
                        <button
                          type="button"
                          onClick={() => startEdit(exp)}
                          aria-label="Edit"
                          className="pressable w-9 h-9 rounded-lg flex items-center justify-center text-[#64748B] hover:bg-[#F7F8FA]"
                        >
                          <PencilSimple size={17} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(exp)}
                          aria-label="Delete"
                          className="pressable w-9 h-9 rounded-lg flex items-center justify-center text-[#DC2626] hover:bg-[#FEE2E2]/50"
                        >
                          <Trash size={17} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>

      <BottomSheet open={Boolean(editing)} onClose={() => setEditing(null)} title={labels.editExpenseTitle}>
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <FormField
            label={labels.expenseAmountLabel}
            prefix={shop.currency === 'USD' ? '$' : '៛'}
            type="number"
            step={shop.currency === 'USD' ? '0.05' : '100'}
            min="0"
            value={editAmountRaw}
            onChange={(e) => setEditAmountRaw(e.target.value)}
            className="tabular-nums font-bold"
          />

          <div className="flex flex-wrap gap-2">
            {EXPENSE_CATEGORIES.map(({ id }) => (
              <button
                key={id}
                type="button"
                onClick={() => setEditCategory(id)}
                className={`pressable min-h-[38px] px-3 rounded-lg text-[13px] font-semibold border ${
                  editCategory === id
                    ? 'bg-[#15803D] text-white border-[#15803D]'
                    : 'bg-white text-[#17211B] border-[#E2E8F0]'
                }`}
              >
                {labels.expenseCategories[id]}
              </button>
            ))}
          </div>

          <FormField
            label={labels.expenseNoteLabel}
            value={editNote}
            onChange={(e) => setEditNote(e.target.value)}
          />

          <Button type="submit">{labels.saveChanges}</Button>
        </form>
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={labels.deleteExpenseConfirmTitle}
        body={labels.deleteExpenseConfirmBody}
        confirmLabel={labels.confirmDelete}
        cancelLabel={labels.cancel}
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteExpense(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
