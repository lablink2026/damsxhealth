import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

function computeExpiryStatus(expiryDate: string | null): 'expired' | 'expiring_soon' | 'ok' | 'none' {
  if (!expiryDate) return 'none';
  const todayStr = new Date().toISOString().slice(0, 10);
  const soonDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (expiryDate < todayStr) return 'expired';
  if (expiryDate <= soonDate) return 'expiring_soon';
  return 'ok';
}

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:inventory.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;

  try {
    const data = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const itemsRes = await scopedDb.query<{
          id: string;
          sku: string;
          name: string;
          item_type: string;
          unit: string;
          quantity_on_hand: string;
          minimum_threshold: string;
          reorder_quantity: string;
          unit_cost_kobo: number;
          batch_number: string | null;
          expiry_date: string | null;
          storage_condition: string | null;
          linked_test_code: string | null;
          is_active: boolean;
          department_id: string | null;
          department_name: string | null;
          supplier_id: string | null;
          supplier_name: string | null;
          updated_at: string;
        }>(
          `SELECT i.id, i.sku, i.name, i.item_type, i.unit,
                  i.quantity_on_hand::text, i.minimum_threshold::text, i.reorder_quantity::text,
                  i.unit_cost_kobo, i.batch_number, i.expiry_date::text, i.storage_condition,
                  i.linked_test_code, i.is_active, i.department_id, d.name AS department_name,
                  i.supplier_id, s.name AS supplier_name, i.updated_at
           FROM inventory_items i
           LEFT JOIN departments d ON d.id = i.department_id
           LEFT JOIN suppliers s ON s.id = i.supplier_id
           WHERE i.lab_id = $1
           ORDER BY i.is_active DESC, i.name ASC`,
          [lab.id]
        );

        const suppliersRes = await scopedDb.query<{
          id: string;
          name: string;
          contact_name: string | null;
          email: string | null;
          phone: string | null;
          address: string | null;
          lead_time_days: number;
          payment_terms: string | null;
          is_active: boolean;
        }>(
          `SELECT id, name, contact_name, email, phone, address, lead_time_days, payment_terms, is_active
           FROM suppliers
           WHERE lab_id = $1
           ORDER BY is_active DESC, name ASC`,
          [lab.id]
        );

        const purchasesRes = await scopedDb.query<{
          id: string;
          item_id: string;
          item_name: string;
          sku: string;
          supplier_name: string | null;
          invoice_number: string;
          quantity: string;
          unit_cost_kobo: number;
          total_cost_kobo: number;
          batch_number: string | null;
          expiry_date: string | null;
          purchased_at: string;
          notes: string | null;
        }>(
          `SELECT p.id, p.item_id, i.name AS item_name, i.sku, s.name AS supplier_name,
                  p.invoice_number, p.quantity::text, p.unit_cost_kobo, p.total_cost_kobo,
                  p.batch_number, p.expiry_date::text, p.purchased_at, p.notes
           FROM inventory_purchases p
           JOIN inventory_items i ON i.id = p.item_id
           LEFT JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.lab_id = $1
           ORDER BY p.purchased_at DESC
           LIMIT 50`,
          [lab.id]
        );

        const movementsRes = await scopedDb.query<{
          id: string;
          item_id: string;
          item_name: string;
          sku: string;
          unit: string;
          movement_type: string;
          quantity_delta: string;
          balance_after: string;
          reason: string;
          actor_name: string | null;
          created_at: string;
        }>(
          `SELECT m.id, m.item_id, i.name AS item_name, i.sku, i.unit,
                  m.movement_type, m.quantity_delta::text, m.balance_after::text,
                  m.reason, u.full_name AS actor_name, m.created_at
           FROM stock_movements m
           JOIN inventory_items i ON i.id = m.item_id
           LEFT JOIN users u ON u.id = m.actor_id
           WHERE m.lab_id = $1
           ORDER BY m.created_at DESC
           LIMIT 60`,
          [lab.id]
        );

        const deptsRes = await scopedDb.query<{ id: string; code: string; name: string }>(
          `SELECT id, code, name FROM departments WHERE lab_id = $1 AND is_active = true ORDER BY name ASC`,
          [lab.id]
        );

        const items = itemsRes.rows.map((i) => {
          const qty = Number(i.quantity_on_hand);
          const min = Number(i.minimum_threshold);
          const stockStatus = qty <= 0 ? 'out_of_stock' : qty <= min ? 'low_stock' : 'healthy';
          const expiryStatus = computeExpiryStatus(i.expiry_date);
          return {
            id: i.id,
            sku: i.sku,
            name: i.name,
            itemType: i.item_type,
            unit: i.unit,
            quantityOnHand: qty,
            minimumThreshold: min,
            reorderQuantity: Number(i.reorder_quantity),
            unitCostKobo: i.unit_cost_kobo,
            totalValueKobo: Math.round(qty * i.unit_cost_kobo),
            batchNumber: i.batch_number,
            expiryDate: i.expiry_date,
            storageCondition: i.storage_condition,
            linkedTestCode: i.linked_test_code,
            isActive: i.is_active,
            departmentId: i.department_id,
            departmentName: i.department_name,
            supplierId: i.supplier_id,
            supplierName: i.supplier_name,
            stockStatus,
            expiryStatus,
            updatedAt: i.updated_at
          };
        });

        const activeItems = items.filter((i) => i.isActive);
        return {
          summary: {
            totalItems: activeItems.length,
            totalValuationKobo: activeItems.reduce((sum, i) => sum + i.totalValueKobo, 0),
            lowStockCount: activeItems.filter((i) => i.stockStatus === 'low_stock' || i.stockStatus === 'out_of_stock').length,
            expiringSoonCount: activeItems.filter((i) => i.expiryStatus === 'expiring_soon').length,
            expiredCount: activeItems.filter((i) => i.expiryStatus === 'expired').length,
            suppliersCount: suppliersRes.rows.filter((s) => s.is_active).length
          },
          items,
          suppliers: suppliersRes.rows.map((s) => ({
            id: s.id,
            name: s.name,
            contactName: s.contact_name,
            email: s.email,
            phone: s.phone,
            address: s.address,
            leadTimeDays: s.lead_time_days,
            paymentTerms: s.payment_terms,
            isActive: s.is_active
          })),
          purchases: purchasesRes.rows.map((p) => ({
            id: p.id,
            itemId: p.item_id,
            itemName: p.item_name,
            sku: p.sku,
            supplierName: p.supplier_name,
            invoiceNumber: p.invoice_number,
            quantity: Number(p.quantity),
            unitCostKobo: p.unit_cost_kobo,
            totalCostKobo: p.total_cost_kobo,
            batchNumber: p.batch_number,
            expiryDate: p.expiry_date,
            purchasedAt: p.purchased_at,
            notes: p.notes
          })),
          movements: movementsRes.rows.map((m) => ({
            id: m.id,
            itemId: m.item_id,
            itemName: m.item_name,
            sku: m.sku,
            unit: m.unit,
            movementType: m.movement_type,
            quantityDelta: Number(m.quantity_delta),
            balanceAfter: Number(m.balance_after),
            reason: m.reason,
            actorName: m.actor_name || 'System',
            createdAt: m.created_at
          })),
          departments: deptsRes.rows
        };
      }
    );

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load inventory' }, { status: 500 });
  }
}

const InventoryPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_supplier'),
    name: z.string().trim().min(2).max(200),
    contactName: z.string().trim().max(150).optional(),
    email: z.string().trim().email().optional().or(z.literal('')),
    phone: z.string().trim().max(50).optional(),
    address: z.string().trim().max(300).optional(),
    leadTimeDays: z.number().int().min(0).max(180).default(5),
    paymentTerms: z.string().trim().max(100).default('Net 14')
  }),
  z.object({
    action: z.literal('create_item'),
    sku: z.string().trim().min(2).max(80).transform((s) => s.toUpperCase().replace(/[^A-Z0-9_-]/g, '')),
    name: z.string().trim().min(2).max(200),
    itemType: z.enum(['reagent', 'consumable', 'calibrator', 'qc_material']).default('reagent'),
    unit: z.string().trim().min(1).max(50).default('kits'),
    initialQuantity: z.number().min(0).max(1000000).default(0),
    minimumThreshold: z.number().min(0).max(1000000).default(5),
    reorderQuantity: z.number().min(0).max(1000000).default(10),
    unitCostKobo: z.number().int().min(0).default(0),
    batchNumber: z.string().trim().max(100).optional(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
    storageCondition: z.string().trim().max(120).optional(),
    departmentId: z.string().uuid().optional().nullable(),
    supplierId: z.string().uuid().optional().nullable(),
    linkedTestCode: z.string().trim().max(50).optional()
  }),
  z.object({
    action: z.literal('record_purchase'),
    itemId: z.string().uuid(),
    supplierId: z.string().uuid().optional().nullable(),
    invoiceNumber: z.string().trim().min(2).max(120),
    quantity: z.number().positive().max(1000000),
    unitCostKobo: z.number().int().min(0),
    batchNumber: z.string().trim().max(100).optional(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
    notes: z.string().trim().max(400).optional()
  }),
  z.object({
    action: z.literal('record_movement'),
    itemId: z.string().uuid(),
    movementType: z.enum(['consumption', 'adjustment', 'expired_writeoff', 'return']),
    quantity: z.number().positive().max(1000000),
    direction: z.enum(['increase', 'decrease']).optional(),
    reason: z.string().trim().min(3).max(400)
  })
]);

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:inventory.manage');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, isPlatformAdmin } = access;
  const ip = getClientIp(req);

  try {
    const json = await req.json().catch(() => null);
    const parsed = InventoryPostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid inventory payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;

    const result = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        if (d.action === 'create_supplier') {
          const sRes = await scopedDb.query<{ id: string; name: string }>(
            `INSERT INTO suppliers (lab_id, name, contact_name, email, phone, address, lead_time_days, payment_terms)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id, name`,
            [lab.id, d.name, d.contactName || null, d.email || null, d.phone || null, d.address || null, d.leadTimeDays, d.paymentTerms]
          );
          return {
            status: 201,
            payload: { supplier: sRes.rows[0] },
            audit: {
              action: 'SUPPLIER_CREATED',
              entityType: 'supplier',
              entityId: sRes.rows[0].id,
              description: `Added inventory supplier ${sRes.rows[0].name}`
            }
          } as const;
        }

        if (d.action === 'create_item') {
          if (d.departmentId) {
            const dc = await scopedDb.query('SELECT id FROM departments WHERE id = $1 AND lab_id = $2', [d.departmentId, lab.id]);
            if (!dc.rows[0]) return { status: 400, error: 'Department does not belong to this laboratory' } as const;
          }
          if (d.supplierId) {
            const sc = await scopedDb.query('SELECT id FROM suppliers WHERE id = $1 AND lab_id = $2', [d.supplierId, lab.id]);
            if (!sc.rows[0]) return { status: 400, error: 'Supplier does not belong to this laboratory' } as const;
          }

          const itemRes = await scopedDb.query<{ id: string; sku: string; name: string; quantity_on_hand: string }>(
            `INSERT INTO inventory_items (
               lab_id, department_id, supplier_id, sku, name, item_type, unit,
               quantity_on_hand, minimum_threshold, reorder_quantity, unit_cost_kobo,
               batch_number, expiry_date, storage_condition, linked_test_code
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
             RETURNING id, sku, name, quantity_on_hand::text`,
            [
              lab.id,
              d.departmentId || null,
              d.supplierId || null,
              d.sku,
              d.name,
              d.itemType,
              d.unit,
              d.initialQuantity,
              d.minimumThreshold,
              d.reorderQuantity,
              d.unitCostKobo,
              d.batchNumber || null,
              d.expiryDate || null,
              d.storageCondition || '2-8°C Refrigerated',
              d.linkedTestCode ? d.linkedTestCode.toUpperCase() : null
            ]
          );

          const item = itemRes.rows[0];
          if (d.initialQuantity > 0) {
            await scopedDb.query(
              `INSERT INTO stock_movements (
                 lab_id, item_id, movement_type, quantity_delta, balance_after, unit_cost_kobo, reason, actor_id
               )
               VALUES ($1, $2, 'receipt', $3, $3, $4, 'Initial inventory registration', $5)`,
              [lab.id, item.id, d.initialQuantity, d.unitCostKobo, user.id]
            );
          }

          return {
            status: 201,
            payload: { item: { id: item.id, sku: item.sku, name: item.name, quantityOnHand: Number(item.quantity_on_hand) } },
            audit: {
              action: 'INVENTORY_ITEM_CREATED',
              entityType: 'inventory_item',
              entityId: item.id,
              description: `Added ${item.name} (${item.sku}) with opening qty ${d.initialQuantity}`
            }
          } as const;
        }

        if (d.action === 'record_purchase') {
          const itemCheck = await scopedDb.query<{ id: string; name: string; quantity_on_hand: string; supplier_id: string | null }>(
            'SELECT id, name, quantity_on_hand::text, supplier_id FROM inventory_items WHERE id = $1 AND lab_id = $2 FOR UPDATE',
            [d.itemId, lab.id]
          );
          const item = itemCheck.rows[0];
          if (!item) return { status: 404, error: 'Inventory item not found' } as const;

          const effectiveSupplierId = d.supplierId ?? item.supplier_id;
          if (effectiveSupplierId) {
            const sc = await scopedDb.query('SELECT id FROM suppliers WHERE id = $1 AND lab_id = $2', [effectiveSupplierId, lab.id]);
            if (!sc.rows[0]) return { status: 400, error: 'Supplier does not belong to this laboratory' } as const;
          }

          const totalCost = Math.round(d.quantity * d.unitCostKobo);
          const purchaseRes = await scopedDb.query<{ id: string }>(
            `INSERT INTO inventory_purchases (
               lab_id, item_id, supplier_id, invoice_number, quantity, unit_cost_kobo,
               total_cost_kobo, batch_number, expiry_date, recorded_by, notes
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             RETURNING id`,
            [
              lab.id,
              item.id,
              effectiveSupplierId,
              d.invoiceNumber,
              d.quantity,
              d.unitCostKobo,
              totalCost,
              d.batchNumber || null,
              d.expiryDate || null,
              user.id,
              d.notes || null
            ]
          );

          const updRes = await scopedDb.query<{ quantity_on_hand: string }>(
            `UPDATE inventory_items
             SET quantity_on_hand = quantity_on_hand + $2,
                 unit_cost_kobo = $3,
                 batch_number = COALESCE($4, batch_number),
                 expiry_date = COALESCE($5::date, expiry_date),
                 supplier_id = COALESCE($6, supplier_id),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
             RETURNING quantity_on_hand::text`,
            [item.id, d.quantity, d.unitCostKobo, d.batchNumber || null, d.expiryDate || null, effectiveSupplierId]
          );

          const newBalance = Number(updRes.rows[0].quantity_on_hand);
          await scopedDb.query(
            `INSERT INTO stock_movements (
               lab_id, item_id, purchase_id, movement_type, quantity_delta, balance_after, unit_cost_kobo, reason, actor_id
             )
             VALUES ($1, $2, $3, 'receipt', $4, $5, $6, $7, $8)`,
            [lab.id, item.id, purchaseRes.rows[0].id, d.quantity, newBalance, d.unitCostKobo, `Purchase invoice ${d.invoiceNumber}`, user.id]
          );

          return {
            status: 201,
            payload: { purchaseId: purchaseRes.rows[0].id, newBalance },
            audit: {
              action: 'INVENTORY_PURCHASED',
              entityType: 'inventory_item',
              entityId: item.id,
              description: `Restocked +${d.quantity} of ${item.name} via invoice ${d.invoiceNumber} (bal=${newBalance})`
            }
          } as const;
        }

        // record_movement
        const itemCheck = await scopedDb.query<{ id: string; name: string; quantity_on_hand: string; unit_cost_kobo: number }>(
          'SELECT id, name, quantity_on_hand::text, unit_cost_kobo FROM inventory_items WHERE id = $1 AND lab_id = $2 FOR UPDATE',
          [d.itemId, lab.id]
        );
        const item = itemCheck.rows[0];
        if (!item) return { status: 404, error: 'Inventory item not found' } as const;

        const isPositive = d.movementType === 'return' || (d.movementType === 'adjustment' && d.direction === 'increase');
        const delta = isPositive ? d.quantity : -d.quantity;
        const currentQty = Number(item.quantity_on_hand);
        const nextQty = Number((currentQty + delta).toFixed(2));

        if (nextQty < 0) {
          return {
            status: 400,
            error: `Insufficient stock on hand (${currentQty}) for requested deduction (${d.quantity}).`
          } as const;
        }

        await scopedDb.query(
          `UPDATE inventory_items
           SET quantity_on_hand = $2,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [item.id, nextQty]
        );

        await scopedDb.query(
          `INSERT INTO stock_movements (
             lab_id, item_id, movement_type, quantity_delta, balance_after, unit_cost_kobo, reason, actor_id
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [lab.id, item.id, d.movementType, delta, nextQty, item.unit_cost_kobo, d.reason, user.id]
        );

        return {
          status: 200,
          payload: { updated: true, newBalance: nextQty },
          audit: {
            action: 'STOCK_MOVEMENT_LOGGED',
            entityType: 'inventory_item',
            entityId: item.id,
            description: `${d.movementType} (${delta > 0 ? `+${delta}` : delta}) on ${item.name}: ${d.reason} (bal=${nextQty})`
          }
        } as const;
      }
    );

    if ('error' in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: result.audit.action,
      entityType: result.audit.entityType,
      entityId: result.audit.entityId,
      description: result.audit.description,
      ipAddress: ip
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err: any) {
    const isDup = String(err.message || '').toLowerCase().includes('unique');
    return NextResponse.json(
      { error: isDup ? 'A duplicate SKU, supplier name, or invoice entry already exists.' : err.message || 'Inventory update failed' },
      { status: isDup ? 409 : 500 }
    );
  }
}

const UpdateItemSchema = z.object({
  itemId: z.string().uuid(),
  minimumThreshold: z.number().min(0).max(1000000).optional(),
  reorderQuantity: z.number().min(0).max(1000000).optional(),
  unitCostKobo: z.number().int().min(0).optional(),
  batchNumber: z.string().trim().max(100).optional().nullable(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
  storageCondition: z.string().trim().max(120).optional().nullable(),
  isActive: z.boolean().optional()
});

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:inventory.manage');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, isPlatformAdmin } = access;

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateItemSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid inventory item update payload' }, { status: 400 });
    }
    const d = parsed.data;

    const updated = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const res = await scopedDb.query<{ id: string; name: string }>(
          `UPDATE inventory_items
           SET minimum_threshold = COALESCE($3, minimum_threshold),
               reorder_quantity = COALESCE($4, reorder_quantity),
               unit_cost_kobo = COALESCE($5, unit_cost_kobo),
               batch_number = CASE WHEN $6::text IS NOT NULL THEN $6 ELSE batch_number END,
               expiry_date = CASE WHEN $7::text IS NOT NULL AND $7 <> '' THEN $7::date ELSE expiry_date END,
               storage_condition = COALESCE($8, storage_condition),
               is_active = COALESCE($9, is_active),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND lab_id = $2
           RETURNING id, name`,
          [
            d.itemId,
            lab.id,
            d.minimumThreshold ?? null,
            d.reorderQuantity ?? null,
            d.unitCostKobo ?? null,
            d.batchNumber !== undefined ? d.batchNumber : null,
            d.expiryDate !== undefined ? d.expiryDate : null,
            d.storageCondition !== undefined ? d.storageCondition : null,
            d.isActive ?? null
          ]
        );
        return res.rows[0];
      }
    );

    if (!updated) {
      return NextResponse.json({ error: 'Inventory item not found' }, { status: 404 });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: 'INVENTORY_ITEM_UPDATED',
      entityType: 'inventory_item',
      entityId: updated.id,
      description: `Updated settings/thresholds for ${updated.name}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ updated: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update item' }, { status: 500 });
  }
}
