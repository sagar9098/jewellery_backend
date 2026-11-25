export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[c]);
export function invoiceHtml(order, site) {
  site = order.seller || site;
  const e = escapeHtml,
    m = value => 'INR ' + Number(value || 0).toLocaleString('en-IN'),
    a = order.billingAddress || order.address;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Invoice ${e(order.number)}</title><style>body{font:15px/1.6 system-ui;max-width:900px;margin:40px auto;padding:24px;color:#321c26}h1,h2{color:#691027}table{width:100%;border-collapse:collapse}td,th{padding:12px;border-bottom:1px solid #ddd;text-align:left}dl{margin-left:auto;max-width:320px}dt{float:left}dd{text-align:right}.addresses{display:flex;gap:50px}@media print{button{display:none}body{margin:0}}</style></head><body><button onclick="window.print()">Print / Save PDF</button><h1>${e(site.brand)} — Invoice</h1><p>${e(order.number)} · ${e(new Date(order.createdAt).toLocaleDateString('en-IN'))}</p><div class="addresses"><section><h2>Seller</h2><p>${e(site.contact?.address)}<br>${e(site.contact?.email)}${site.commerce?.gstin ? '<br>GSTIN: ' + e(site.commerce.gstin) : ''}</p></section><section><h2>Bill to</h2><p>${e(a.name)}<br>${e(a.line1)} ${e(a.line2)}<br>${e(a.city)}, ${e(a.state)} ${e(a.pincode)}</p></section></div><table><thead><tr><th>Item / SKU</th><th>Size</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${order.items.map(i => `<tr><td>${e(i.name)}<br><small>${e(i.variantSku || '')} ${i.mode === 'rent' ? 'Rental: ' + e(i.rentalDays) + ' days' : ''}</small></td><td>${e(i.size)} ${e(i.color || '')}</td><td>${i.quantity}</td><td>${m(i.price * i.quantity * (i.rentalDays || 1))}</td></tr>`).join('')}</tbody></table><dl><dt>Subtotal</dt><dd>${m(order.subtotal)}</dd><dt>Discount</dt><dd>-${m(order.discount)}</dd><dt>Delivery</dt><dd>${m(order.shipping)}</dd><dt>Tax${order.taxIncluded ? ' (included)' : ''}</dt><dd>${m(order.tax)}</dd><dt>Refundable deposit</dt><dd>${m(order.depositAmount)}</dd><dt><strong>Total</strong></dt><dd><strong>${m(order.total)}</strong></dd></dl><p>Payment: ${e(order.paymentMethod)} · ${e(order.paymentStatus)}</p></body></html>`;
}
