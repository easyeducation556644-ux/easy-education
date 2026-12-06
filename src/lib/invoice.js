const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])

// Opens a print-ready invoice; choose "Save as PDF" in the print dialog to download it.
export function openInvoice(sale) {
  const popup = window.open("", "_blank")
  if (!popup) return false
  const logo = `${window.location.origin}/icon-512x512.png`
  const free = Number(sale.amount) === 0
  const rows = (sale.courses.length ? sale.courses : [sale.courseName || "—"])
    .map((title, index) => `<tr><td>${index + 1}</td><td>${esc(title)}</td></tr>`)
    .join("")
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(sale.orderId || "")}</title>
<style>
  *{box-sizing:border-box} body{font-family:Segoe UI,Arial,sans-serif;color:#0f172a;margin:0;padding:32px;background:#f1f5f9}
  .sheet{max-width:780px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,.08)}
  .head{display:flex;justify-content:space-between;align-items:center;padding:28px 36px;background:linear-gradient(135deg,#3b82f6,#8b5cf6);color:#fff}
  .brand{display:flex;align-items:center;gap:14px} .brand img{width:56px;height:56px;border-radius:12px;background:#fff;padding:4px}
  .brand h1{margin:0;font-size:22px} .brand p{margin:2px 0 0;font-size:12px;opacity:.85}
  .title{text-align:right} .title h2{margin:0;font-size:26px;letter-spacing:2px} .title p{margin:4px 0 0;font-size:13px;opacity:.9}
  .body{padding:30px 36px} .grid{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-bottom:26px}
  .label{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#64748b;margin-bottom:4px}
  .val{font-size:15px;font-weight:600} .sub{font-size:13px;color:#475569;font-weight:400}
  table{width:100%;border-collapse:collapse;margin-bottom:22px} th{background:#f1f5f9;text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.8px;color:#475569;padding:10px 12px}
  td{padding:12px;border-bottom:1px solid #e2e8f0;font-size:14px} th:first-child,td:first-child{width:48px}
  .total{display:flex;justify-content:flex-end} .total div{min-width:240px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 18px}
  .total .row{display:flex;justify-content:space-between;font-size:14px;margin:4px 0} .total .grand{font-size:18px;font-weight:700;color:#3b82f6;border-top:1px solid #e2e8f0;padding-top:8px;margin-top:8px}
  .badge{display:inline-block;padding:3px 12px;border-radius:99px;font-size:12px;font-weight:700;background:${free ? "#e0e7ff" : "#dcfce7"};color:${free ? "#4338ca" : "#15803d"}}
  .note{margin:0 36px 22px;padding:14px 18px;border-radius:10px;background:#eff6ff;border:1px solid #bfdbfe;color:#1e3a8a;font-size:13px;line-height:1.6}
  .foot{padding:18px 36px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#64748b}
  .btn{display:block;margin:18px auto 0;padding:10px 22px;border:0;border-radius:8px;background:#3b82f6;color:#fff;font-size:14px;cursor:pointer}
  @media print{body{background:#fff;padding:0}.sheet{box-shadow:none;border-radius:0}.btn{display:none}}
</style></head><body>
<div class="sheet">
  <div class="head"><div class="brand"><img src="${logo}" alt="Easy Education"><div><h1>Easy Education</h1><p>HSC academic &amp; admission courses</p></div></div>
  <div class="title"><h2>INVOICE</h2><p>${esc(sale.orderId || "—")}</p></div></div>
  <div class="body">
    <div class="grid">
      <div><div class="label">Billed to</div><div class="val">${esc(sale.name)}<div class="sub">${esc(sale.email)}</div></div></div>
      <div><div class="label">Order ID</div><div class="val">${esc(sale.orderId || "—")}<div class="sub">${sale.courses.length || 1} course${(sale.courses.length || 1) > 1 ? "s" : ""}</div></div></div>
      <div><div class="label">Date of access</div><div class="val">${esc(sale.dateText)}</div></div>
      <div><div class="label">Coupon</div><div class="val">${sale.couponCode ? `${esc(sale.couponCode)}<div class="sub">${sale.couponPercent ? `${esc(sale.couponPercent)}% discount applied` : "Coupon applied"}</div>` : `N/A<div class="sub">No coupon used</div>`}</div></div>
      <div><div class="label">Status</div><div class="val"><span class="badge">${free ? "ENROLLED · FREE" : "PAID"}</span></div></div>
    </div>
    <table><thead><tr><th>#</th><th>Course</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="total"><div><div class="row"><span>Subtotal</span><span>৳${esc(sale.subtotal ?? sale.amount)}</span></div>${Number(sale.discount) > 0 ? `<div class="row"><span>Discount${sale.couponPercent ? ` (${esc(sale.couponPercent)}%)` : ""}</span><span>-৳${esc(sale.discount)}</span></div>` : ""}<div class="row grand"><span>Total</span><span>৳${esc(sale.amount)}</span></div></div></div>
  </div>
  <div class="note"><b>You now have full access.</b> Open <i>My Courses</i> on the Easy Education website to start learning. Need help? Use the Problem Box on the website.</div>
  <div class="foot">Thank you for learning with Easy Education. This is a computer-generated invoice and needs no signature.</div>
</div>
<button class="btn" onclick="window.print()">Download / Print PDF</button>
<script>window.addEventListener('load',function(){setTimeout(function(){window.print()},400)})</script>
</body></html>`)
  popup.document.close()
  return true
}
