import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Search, Calendar, FileText, Trash2, Tag, ArrowDownCircle } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, Expense } from '../db';
import { scheduleSyncToCloud } from '../lib/syncService';
import { formatCurrency, formatDate, cn } from '../lib/utils';
import { useApp } from '../context/AppContext';

export const Expenses: React.FC = () => {
  const { t } = useTranslation();
  const { business } = useApp();
  const [isAdding, setIsAdding] = useState(false);
  
  const expenses = useLiveQuery(
    () => db.expenses.where('businessId').equals(business?.id ?? -1).reverse().sortBy('date'),
    [business?.id],
  ) || [];
  
  const [formData, setFormData] = useState({
    category: '',
    amount: 0,
    note: '',
    date: Date.now()
  });

  const categories = ['Rent', 'Electric', 'Water', 'Staff', 'Transport', 'Marketing', 'Other'];

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.amount <= 0 || !business?.id) return;
    
    await db.expenses.add({
      businessId: business.id,
      ...formData,
      updatedAt: Date.now()
    });
    scheduleSyncToCloud();
    setIsAdding(false);
    setFormData({ category: '', amount: 0, note: '', date: Date.now() });
  };

  const deleteExpense = async (expenseId: number) => {
    await db.expenses.delete(expenseId);
    scheduleSyncToCloud();
  };

  const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center mb-2">
        <h2 className="text-xl font-bold text-secondary">{t('expenses')}</h2>
        <button onClick={() => setIsAdding(true)} className="btn-primary py-2 px-4 rounded-lg flex items-center space-x-1">
          <Plus className="w-5 h-5" />
          <span>{t('addExpense')}</span>
        </button>
      </div>

      <div className="card bg-rose-50 border-rose-100">
        <p className="text-xs font-semibold text-rose-500 uppercase tracking-widest">{t('total')} {t('expenses')}</p>
        <p className="text-2xl font-black text-rose-700 mt-1">{formatCurrency(totalExpenses)}</p>
      </div>

      {isAdding && (
        <div className="card space-y-4 bg-slate-50 border-rose-200">
          <h3 className="font-bold text-secondary">{t('addExpense')}</h3>
          <form onSubmit={handleAdd} className="space-y-3">
            <select 
              value={formData.category}
              onChange={e => setFormData({...formData, category: e.target.value})}
              className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-none"
            >
              <option value="">{t('category')}</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <input 
              type="number"
              placeholder="Kiasi (Amount)" 
              value={formData.amount || ''}
              onChange={e => setFormData({...formData, amount: Number(e.target.value)})}
              className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-none"
            />
            <textarea 
              placeholder={t('note')}
              value={formData.note}
              onChange={e => setFormData({...formData, note: e.target.value})}
              className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-none min-h-[80px]"
            />
            <div className="flex space-x-2">
              <button type="button" onClick={() => setIsAdding(false)} className="flex-1 py-3 text-slate-500 font-bold">Ghairi</button>
              <button type="submit" className="flex-1 btn-primary bg-rose-600 shadow-rose-200 py-3">Hifadhi</button>
            </div>
          </form>
        </div>
      )}

      <div className="space-y-3">
        {expenses.map(expense => (
          <div key={expense.id} className="card flex items-center justify-between group">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 bg-rose-50 rounded-xl flex items-center justify-center text-rose-500">
                <Tag className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-slate-800">{expense.category}</h4>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-tight">{formatDate(expense.date)}</p>
                {expense.note && <p className="text-xs text-slate-500 mt-0.5 italic">"{expense.note}"</p>}
              </div>
            </div>
            <div className="text-right">
              <p className="font-bold text-rose-600">{formatCurrency(expense.amount)}</p>
              <button 
                onClick={() => deleteExpense(expense.id!)}
                className="text-slate-300 hover:text-rose-500 mt-1 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}

        {expenses.length === 0 && !isAdding && (
          <div className="py-20 text-center text-slate-400">
            Hakuna matumizi yaliyorekodiwa bado
          </div>
        )}
      </div>
    </div>
  );
};
