'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabInventoryPage() {
  const { slug, lab, hasPermission } = useLabOS();
  const canManage = hasPermission('lab:inventory.manage');

  const [tab, setTab] = useState<'catalog' | 'purchases' | 'suppliers' | 'movements'>('catalog');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showAddItem, setShowAddItem] = useState(false);
  const [newItem, setNewItem] = useState({
    sku: '',
    name: '',
    itemType: 'reagent',
    unit: 'kits',
    initialQuantity: '10',
    minimumThreshold: '5',
    reorderQuantity: '10',
    unitCostNgn: '15000',
    batchNumber: '',
    expiryDate: '',
    storageCondition: '2-8°C Refrigerated',
    departmentId: '',
    supplierId: '',
    linkedTestCode: ''
  });

  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [newSup, setNewSup] = useState({
    name: '',
    contactName: '',
    email: '',
    phone: '',
    address: '',
    leadTimeDays: '5',
    paymentTerms: 'Net 14'
  });

  const [purchaseForm, setPurchaseForm] = useState({
    itemId: '',
    supplierId: '',
    invoiceNumber: '',
    quantity: '5',
    unitCostNgn: '15000',
    batchNumber: '',
    expiryDate: '',
    notes: ''
  });

  const [movementModal, setMovementModal] = useState<any>(null);
  const [movForm, setMovForm] = useState({
    movementType: 'consumption',
    quantity: '1',
    direction: 'decrease',
    reason: ''
  });

  const [busy, setBusy] = useState(false);
  const currencySymbol = lab.currencyCode === 'NGN' ? '₦' : `${lab.currencyCode} `;

  const loadInventory = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/inventory`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to load inventory');
      setData(body);
      if (body.items?.length > 0 && !purchaseForm.itemId) {
        setPurchaseForm((prev) => ({
          ...prev,
          itemId: body.items[0].id,
          unitCostNgn: String(Math.round((body.items[0].unitCostKobo || 0) / 100))
        }));
      }
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInventory();
  }, [slug]);

  const submitPost = async (payload: Record<string, any>, successMsg: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/inventory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Operation failed');
      setFeedback(successMsg);
      await loadInventory();
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await submitPost(
      {
        action: 'create_item',
        sku: newItem.sku,
        name: newItem.name,
        itemType: newItem.itemType,
        unit: newItem.unit,
        initialQuantity: Number(newItem.initialQuantity || 0),
        minimumThreshold: Number(newItem.minimumThreshold || 5),
        reorderQuantity: Number(newItem.reorderQuantity || 10),
        unitCostKobo: Math.max(0, Math.round(Number(newItem.unitCostNgn || 0) * 100)),
        batchNumber: newItem.batchNumber || undefined,
        expiryDate: newItem.expiryDate || undefined,
        storageCondition: newItem.storageCondition || undefined,
        departmentId: newItem.departmentId || null,
        supplierId: newItem.supplierId || null,
        linkedTestCode: newItem.linkedTestCode || undefined
      },
      `Added ${newItem.name} to inventory.`
    );
    if (ok) {
      setShowAddItem(false);
      setNewItem({
        sku: '',
        name: '',
        itemType: 'reagent',
        unit: 'kits',
        initialQuantity: '10',
        minimumThreshold: '5',
        reorderQuantity: '10',
        unitCostNgn: '15000',
        batchNumber: '',
        expiryDate: '',
        storageCondition: '2-8°C Refrigerated',
        departmentId: '',
        supplierId: '',
        linkedTestCode: ''
      });
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await submitPost(
      {
        action: 'create_supplier',
        name: newSup.name,
        contactName: newSup.contactName || undefined,
        email: newSup.email || undefined,
        phone: newSup.phone || undefined,
        address: newSup.address || undefined,
        leadTimeDays: Number(newSup.leadTimeDays || 5),
        paymentTerms: newSup.paymentTerms || 'Net 14'
      },
      `Supplier ${newSup.name} added.`
    );
    if (ok) {
      setShowAddSupplier(false);
      setNewSup({ name: '', contactName: '', email: '', phone: '', address: '', leadTimeDays: '5', paymentTerms: 'Net 14' });
    }
  };

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await submitPost(
      {
        action: 'record_purchase',
        itemId: purchaseForm.itemId,
        supplierId: purchaseForm.supplierId || null,
        invoiceNumber: purchaseForm.invoiceNumber,
        quantity: Number(purchaseForm.quantity),
        unitCostKobo: Math.max(0, Math.round(Number(purchaseForm.unitCostNgn || 0) * 100)),
        batchNumber: purchaseForm.batchNumber || undefined,
        expiryDate: purchaseForm.expiryDate || undefined,
        notes: purchaseForm.notes || undefined
      },
      `Restock invoice ${purchaseForm.invoiceNumber} recorded.`
    );
    if (ok) {
      setPurchaseForm((p) => ({ ...p, invoiceNumber: '', batchNumber: '', notes: '' }));
    }
  };

  const handleMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementModal) return;
    const ok = await submitPost(
      {
        action: 'record_movement',
        itemId: movementModal.id,
        movementType: movForm.movementType,
        quantity: Number(movForm.quantity),
        direction: movForm.movementType === 'adjustment' ? movForm.direction : undefined,
        reason: movForm.reason
      },
      `Stock movement recorded for ${movementModal.name}.`
    );
    if (ok) {
      setMovementModal(null);
      setMovForm({ movementType: 'consumption', quantity: '1', direction: 'decrease', reason: '' });
    }
  };

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="eyebrow-label text-[var(--accent)]">Reagents, Lots &amp; Procurement</span>
          <h1 className="text-2xl font-extrabold text-[var(--text)]">Inventory Management</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Track laboratory reagents, consumables, batch numbers, expiry dates, suppliers, purchases, and immutable consumption movements.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setShowAddItem((s) => !s)} className="btn-primary-pill px-4 py-2 text-xs font-bold text-white">
              {showAddItem ? 'Close Form' : '+ Add Reagent / Item'}
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
            <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Active SKUs</span>
            <div className="text-2xl font-serif italic text-[var(--text)]">{summary.totalItems}</div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">{summary.suppliersCount} approved suppliers</div>
          </div>

          <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
            <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Stock Valuation</span>
            <div className="text-2xl font-serif italic text-[var(--accent)]">
              {currencySymbol}{(summary.totalValuationKobo / 100).toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">On-hand asset value</div>
          </div>

          <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
            <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Low Stock Alerts</span>
            <div className={`text-2xl font-serif italic ${summary.lowStockCount > 0 ? 'text-[var(--attention)]' : 'text-[var(--text)]'}`}>
              {summary.lowStockCount}
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">At or below minimum threshold</div>
          </div>

          <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
            <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Expiry Warnings</span>
            <div
              className={`text-2xl font-serif italic ${
                summary.expiredCount + summary.expiringSoonCount > 0 ? 'text-[var(--critical)]' : 'text-[var(--text)]'
              }`}
            >
              {summary.expiredCount} exp · {summary.expiringSoonCount} soon
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">30-day rolling expiry window</div>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-4 rounded-2xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[var(--accent)] text-xs font-semibold">
          {feedback}
        </div>
      )}

      {/* Add Inventory Item Form */}
      {showAddItem && canManage && (
        <form onSubmit={handleCreateItem} className="rounded-3xl glass p-6 border border-[var(--accent)]/30 space-y-4">
          <h2 className="text-base font-bold text-[var(--text)]">Register New Reagent or Consumable</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <input
              required
              placeholder="SKU (e.g. RGT-CHEM-LFT)"
              value={newItem.sku}
              onChange={(e) => setNewItem({ ...newItem, sku: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              required
              placeholder="Item Name"
              value={newItem.name}
              onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)] sm:col-span-2"
            />
            <select
              value={newItem.itemType}
              onChange={(e) => setNewItem({ ...newItem, itemType: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="reagent">Reagent</option>
              <option value="consumable">Consumable</option>
              <option value="calibrator">Calibrator</option>
              <option value="qc_material">QC Material</option>
            </select>
            <input
              required
              placeholder="Unit (kits, boxes, packs)"
              value={newItem.unit}
              onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              type="number"
              step="0.5"
              min="0"
              placeholder="Opening Qty"
              value={newItem.initialQuantity}
              onChange={(e) => setNewItem({ ...newItem, initialQuantity: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              type="number"
              step="0.5"
              min="0"
              placeholder="Min Threshold"
              value={newItem.minimumThreshold}
              onChange={(e) => setNewItem({ ...newItem, minimumThreshold: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              type="number"
              min="0"
              placeholder={`Unit Cost (${currencySymbol})`}
              value={newItem.unitCostNgn}
              onChange={(e) => setNewItem({ ...newItem, unitCostNgn: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              placeholder="Batch / Lot Number"
              value={newItem.batchNumber}
              onChange={(e) => setNewItem({ ...newItem, batchNumber: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              type="date"
              value={newItem.expiryDate}
              onChange={(e) => setNewItem({ ...newItem, expiryDate: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <select
              value={newItem.departmentId}
              onChange={(e) => setNewItem({ ...newItem, departmentId: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="">-- Department (optional) --</option>
              {(data?.departments || []).map((d: any) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={newItem.supplierId}
              onChange={(e) => setNewItem({ ...newItem, supplierId: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="">-- Supplier (optional) --</option>
              {(data?.suppliers || []).map((s: any) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" disabled={busy} className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white">
            {busy ? 'Saving...' : 'Create Inventory Item'}
          </button>
        </form>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'catalog', label: 'Stock Catalog' },
          { id: 'purchases', label: 'Purchases & Restock' },
          { id: 'suppliers', label: 'Suppliers Directory' },
          { id: 'movements', label: 'Stock Movements' }
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as any)}
            className={`px-4 py-2 rounded-full text-xs font-bold border transition ${
              tab === t.id
                ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                : 'bg-[var(--bg-raised)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {loading ? (
        <div className="rounded-3xl glass p-8 border border-[var(--border)] text-xs font-mono text-[var(--text-muted)]">
          Loading inventory records...
        </div>
      ) : tab === 'catalog' ? (
        <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto">
          {(data?.items || []).length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">No inventory items registered yet.</p>
          ) : (
            <table className="w-full text-left text-xs border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3 px-3">SKU &amp; Item</th>
                  <th className="py-3 px-3">Batch / Expiry</th>
                  <th className="py-3 px-3">On Hand / Min</th>
                  <th className="py-3 px-3">Unit Cost</th>
                  <th className="py-3 px-3">Alerts</th>
                  {canManage && <th className="py-3 px-3 text-right">Stock Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.items.map((item: any) => (
                  <tr key={item.id} className="hover:bg-[var(--surface)]/40">
                    <td className="py-3.5 px-3">
                      <div className="font-bold text-[var(--text)]">{item.name}</div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">
                        {item.sku} · {item.itemType} {item.departmentName ? `· ${item.departmentName}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[11px]">
                      <div>{item.batchNumber || '—'}</div>
                      <div
                        className={
                          item.expiryStatus === 'expired'
                            ? 'text-[var(--critical)] font-bold'
                            : item.expiryStatus === 'expiring_soon'
                              ? 'text-[var(--attention)] font-bold'
                              : 'text-[var(--text-muted)]'
                        }
                      >
                        {item.expiryDate || 'No expiry'}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-mono">
                      <span className="font-bold text-[var(--text)]">
                        {item.quantityOnHand} {item.unit}
                      </span>
                      <div className="text-[10px] text-[var(--text-muted)]">min: {item.minimumThreshold}</div>
                    </td>
                    <td className="py-3.5 px-3 font-mono">
                      {currencySymbol}{(item.unitCostKobo / 100).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="flex flex-wrap gap-1">
                        {item.stockStatus !== 'healthy' && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-[var(--attention)] border border-[var(--attention)]/30">
                            {item.stockStatus.replace('_', ' ')}
                          </span>
                        )}
                        {item.expiryStatus === 'expired' && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-red-500/15 text-[var(--critical)] border border-[var(--critical)]/30">
                            expired
                          </span>
                        )}
                        {item.expiryStatus === 'expiring_soon' && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-[var(--attention)] border border-[var(--attention)]/30">
                            expiring soon
                          </span>
                        )}
                        {item.stockStatus === 'healthy' && (item.expiryStatus === 'ok' || item.expiryStatus === 'none') && (
                          <span className="text-[10px] font-mono text-emerald-600">Healthy</span>
                        )}
                      </div>
                    </td>
                    {canManage && (
                      <td className="py-3.5 px-3 text-right">
                        <button
                          onClick={() => setMovementModal(item)}
                          className="btn-secondary-pill px-3 py-1.5 text-[11px] font-semibold"
                        >
                          Consume / Adjust
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : tab === 'purchases' ? (
        <div className="space-y-6">
          {canManage && (data?.items || []).length > 0 && (
            <form onSubmit={handlePurchase} className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
              <h2 className="text-base font-bold text-[var(--text)]">Record Purchase Receipt (Auto-Restock)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <select
                  required
                  value={purchaseForm.itemId}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, itemId: e.target.value })}
                  className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                >
                  {data.items.map((it: any) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({it.sku})
                    </option>
                  ))}
                </select>
                <select
                  value={purchaseForm.supplierId}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierId: e.target.value })}
                  className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                >
                  <option value="">-- Default Supplier --</option>
                  {(data.suppliers || []).map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Supplier Invoice #"
                  value={purchaseForm.invoiceNumber}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, invoiceNumber: e.target.value })}
                  className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                />
                <input
                  required
                  type="number"
                  step="0.5"
                  min="0.5"
                  placeholder="Qty Received"
                  value={purchaseForm.quantity}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, quantity: e.target.value })}
                  className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                />
                <input
                  required
                  type="number"
                  min="0"
                  placeholder={`Unit Cost (${currencySymbol})`}
                  value={purchaseForm.unitCostNgn}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, unitCostNgn: e.target.value })}
                  className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                />
                <input
                  placeholder="New Lot / Batch #"
                  value={purchaseForm.batchNumber}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, batchNumber: e.target.value })}
                  className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                />
                <input
                  type="date"
                  value={purchaseForm.expiryDate}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, expiryDate: e.target.value })}
                  className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                />
                <input
                  placeholder="Receipt Notes"
                  value={purchaseForm.notes}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })}
                  className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                />
              </div>
              <button type="submit" disabled={busy} className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white">
                {busy ? 'Recording...' : 'Record Purchase & Increment Stock'}
              </button>
            </form>
          )}

          <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto">
            <h2 className="text-base font-bold text-[var(--text)] mb-3">Purchase Invoices</h2>
            {(data?.purchases || []).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">No purchase invoices recorded yet.</p>
            ) : (
              <table className="w-full text-left text-xs border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                    <th className="py-3 px-3">Invoice</th>
                    <th className="py-3 px-3">Item &amp; Batch</th>
                    <th className="py-3 px-3">Supplier</th>
                    <th className="py-3 px-3">Qty</th>
                    <th className="py-3 px-3">Total Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.purchases.map((p: any) => (
                    <tr key={p.id}>
                      <td className="py-3 px-3 font-mono font-bold text-[var(--accent)]">{p.invoiceNumber}</td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[var(--text)]">{p.itemName}</div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]">
                          {p.batchNumber || '—'} · Exp {p.expiryDate || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[var(--text-muted)]">{p.supplierName || 'Direct'}</td>
                      <td className="py-3 px-3 font-mono">{p.quantity}</td>
                      <td className="py-3 px-3 font-mono font-bold">{currencySymbol}{(p.totalCostKobo / 100).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : tab === 'suppliers' ? (
        <div className="space-y-6">
          {canManage && (
            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[var(--text)]">Approved Laboratory Suppliers</h2>
                <button onClick={() => setShowAddSupplier((s) => !s)} className="btn-secondary-pill px-4 py-1.5 text-xs font-semibold">
                  {showAddSupplier ? 'Cancel' : '+ Add Supplier'}
                </button>
              </div>
              {showAddSupplier && (
                <form onSubmit={handleCreateSupplier} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2">
                  <input
                    required
                    placeholder="Supplier Name"
                    value={newSup.name}
                    onChange={(e) => setNewSup({ ...newSup, name: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  />
                  <input
                    placeholder="Contact Person"
                    value={newSup.contactName}
                    onChange={(e) => setNewSup({ ...newSup, contactName: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  />
                  <input
                    placeholder="Phone"
                    value={newSup.phone}
                    onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  />
                  <input
                    type="email"
                    placeholder="Orders Email"
                    value={newSup.email}
                    onChange={(e) => setNewSup({ ...newSup, email: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  />
                  <input
                    placeholder="Payment Terms (e.g. Net 14)"
                    value={newSup.paymentTerms}
                    onChange={(e) => setNewSup({ ...newSup, paymentTerms: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  />
                  <button type="submit" disabled={busy} className="btn-primary-pill px-4 py-2 font-bold text-white">
                    Save Supplier
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(data?.suppliers || []).map((s: any) => (
              <div key={s.id} className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1.5 text-xs">
                <div className="font-bold text-sm text-[var(--text)]">{s.name}</div>
                <div className="text-[var(--text-muted)]">
                  Contact: {s.contactName || '—'} · {s.phone || '—'} · {s.email || '—'}
                </div>
                <div className="font-mono text-[11px] text-[var(--accent)]">
                  Lead time: {s.leadTimeDays} days · Terms: {s.paymentTerms || 'Standard'}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto">
          <h2 className="text-base font-bold text-[var(--text)] mb-3">Stock Movement Audit Ledger</h2>
          {(data?.movements || []).length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6 text-center">No stock movements logged yet.</p>
          ) : (
            <table className="w-full text-left text-xs border-collapse min-w-[700px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3 px-3">Time</th>
                  <th className="py-3 px-3">Item</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Delta / Bal</th>
                  <th className="py-3 px-3">Reason &amp; Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.movements.map((m: any) => (
                  <tr key={m.id}>
                    <td className="py-3 px-3 font-mono text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                      {new Date(m.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-3 font-semibold text-[var(--text)]">{m.itemName}</td>
                    <td className="py-3 px-3 font-mono uppercase text-[11px] text-[var(--accent)]">{m.movementType}</td>
                    <td className="py-3 px-3 font-mono">
                      <span className={m.quantityDelta >= 0 ? 'text-emerald-600 font-bold' : 'text-[var(--critical)] font-bold'}>
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </span>{' '}
                      → {m.balanceAfter} {m.unit}
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-[var(--text)]">{m.reason}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">By {m.actorName}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Consume / Adjust Modal */}
      {movementModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleMovement}
            className="w-full max-w-md rounded-3xl glass bg-[var(--bg-raised)] p-6 border border-[var(--border)] space-y-4 shadow-xl"
          >
            <div>
              <span className="eyebrow-label text-[10px] text-[var(--accent)]">Stock Movement</span>
              <h3 className="text-lg font-extrabold text-[var(--text)]">{movementModal.name}</h3>
              <p className="text-xs font-mono text-[var(--text-muted)]">
                Current on-hand: {movementModal.quantityOnHand} {movementModal.unit}
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <select
                value={movForm.movementType}
                onChange={(e) => setMovForm({ ...movForm, movementType: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              >
                <option value="consumption">Bench Consumption (-)</option>
                <option value="expired_writeoff">Expired Write-off (-)</option>
                <option value="return">Supplier / Bench Return (+)</option>
                <option value="adjustment">Manual Stock Adjustment</option>
              </select>

              {movForm.movementType === 'adjustment' && (
                <select
                  value={movForm.direction}
                  onChange={(e) => setMovForm({ ...movForm, direction: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                >
                  <option value="decrease">Decrease (-)</option>
                  <option value="increase">Increase (+)</option>
                </select>
              )}

              <input
                required
                type="number"
                step="0.5"
                min="0.5"
                placeholder="Quantity"
                value={movForm.quantity}
                onChange={(e) => setMovForm({ ...movForm, quantity: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />

              <input
                required
                minLength={3}
                placeholder="Reason (e.g. Daily chemistry QC run, lot expiry...)"
                value={movForm.reason}
                onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMovementModal(null)} className="btn-secondary-pill px-4 py-2 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="btn-primary-pill px-5 py-2 text-xs font-bold text-white">
                {busy ? 'Saving...' : 'Commit Movement'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
