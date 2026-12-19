import { Alert, Platform } from 'react-native';
import type { AdminDashboardStats } from '../types/admin';

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]!));
const inr = (n?: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const num = (n?: number) => (Number(n) || 0).toLocaleString('en-IN');

/** Printable A4 report of the dashboard's stats; `scope` is "Global" or the chapter's name. */
export function buildStatsReportHtml(scope: string, s: AdminDashboardStats, extra: { cities?: number; chapters?: number } = {}): string {
  const generated = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const groups: Array<[string, Array<[string, string]>]> = [
    ['Membership', [
      ['Active members', num(s.totalMembers ?? s.activeUsers)],
      ['Total users', num(s.totalUsers)],
      ...(extra.chapters !== undefined ? [['Chapters', num(extra.chapters)] as [string, string]] : []),
      ['Cities', num(extra.cities ?? s.totalCities)],
    ]],
    ['Business', [
      ['Total business', inr(s.totalBusiness)],
      ['Referral business', inr(s.referralsBusiness ?? s.referralTotalAmount)],
      ...(s.cityBusiness !== undefined ? [['City business', inr(s.cityBusiness)] as [string, string]] : []),
    ]],
    ['Activity', [
      ['B-2-B meetings', num(s.totalB2B ?? s.totalMeetings)],
      ['Referrals', num(s.totalReferrals)],
      ['Pending referrals', num(s.pendingReferrals)],
      ['Completed referrals', num(s.completedReferrals)],
      ['Visitors', num(s.totalVisitors)],
    ]],
    ['Platform', [
      ['Events', num(s.totalEvents)],
      ['Upcoming events', num(s.upcomingEvents)],
      ['Asks', num(s.totalAsks)],
      ['Ads', num(s.totalAds)],
    ]],
  ];
  const sections = groups
    .map(([title, rows]) => `<section><h2>${esc(title)}</h2><table>${rows
      .map(([k, v]) => `<tr><td>${esc(k)}</td><td class="v">${esc(v)}</td></tr>`)
      .join('')}</table></section>`)
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>BBCN ${esc(scope)} Statistics</title>
<style>
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; margin: 0; }
header { background: #8B0000; color: #fff; padding: 18px 22px; border-radius: 8px; margin-bottom: 18px; }
header .org { font-size: 12px; letter-spacing: 1px; text-transform: uppercase; color: #FFE4E6; }
header h1 { margin: 4px 0 2px; font-size: 22px; }
header .meta { font-size: 11px; color: #FECDD3; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
section { border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden; break-inside: avoid; }
h2 { margin: 0; padding: 9px 14px; font-size: 12px; text-transform: uppercase; letter-spacing: .5px; color: #8B0000; background: #F8FAFC; border-bottom: 1px solid #E2E8F0; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
td { padding: 8px 14px; border-bottom: 1px solid #F1F5F9; }
tr:last-child td { border-bottom: 0; }
td.v { text-align: right; font-weight: 700; }
footer { margin-top: 18px; font-size: 10px; color: #94A3B8; text-align: center; }
</style></head><body>
<header><div class="org">Brahmin Business Connect (BBCN)</div><h1>${esc(scope)} Statistics</h1><div class="meta">Generated ${esc(generated)}</div></header>
<div class="grid">${sections}</div>
<footer>Figures as shown on the BBCN admin dashboard at the time of download.</footer>
</body></html>`;
}

/** Opens the report in a new tab with the print dialog, where "Save as PDF" is built in. */
export function downloadStatsPdf(html: string): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    Alert.alert('Download PDF', 'PDF download is available in the web admin panel.');
    return;
  }
  const w = window.open('', '_blank');
  if (!w) {
    Alert.alert('Download PDF', 'Allow pop-ups for this site to download the PDF.');
    return;
  }
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}
