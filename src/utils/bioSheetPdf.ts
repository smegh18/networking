import { Platform, Alert, Share } from 'react-native';
import type { User } from '../types';

/**
 * Escapes characters for HTML text.
 */
function escapeHtml(text?: string | null): string {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Generates an executive, beautifully styled HTML document for the Member Bio Sheet PDF.
 */
export function generateBioSheetHtml(user: User, chapterName?: string): string {
  const cleanName = escapeHtml(user.name || 'Member');
  const nowStr = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const chName = escapeHtml(chapterName || user.chapterName || user.chapterId || '-');
  const roleStr = escapeHtml(
    (user.leadershipRole || user.role || 'Member').replace(/_/g, ' ').toUpperCase()
  );

  const city = user.location?.city || user.city || '';
  const state = user.location?.state || '';
  const locStr = escapeHtml([city, state].filter(Boolean).join(', '));
  const primaryService = escapeHtml(user.category || (user.services && user.services[0]) || '-');

  const bio = user.bioSheet || {};
  const gains = bio.gains || {};
  const tops = bio.tops || {};

  const hasLegacyNotes =
    bio.aboutMe ||
    bio.yearsInBusiness ||
    bio.previousJobs ||
    bio.burningDesire ||
    bio.secretToSuccess ||
    bio.unknownFact ||
    bio.hobbies ||
    tops.idealReferral ||
    tops.topProduct ||
    tops.goldenGoose ||
    gains.goals ||
    gains.accomplishments ||
    gains.skills;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BBCN Member Bio Sheet - ${cleanName}</title>
  <style>
    @page {
      size: A4;
      margin: 12mm 15mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 13px;
      line-height: 1.5;
      padding: 8px;
    }
    .header-banner {
      background: linear-gradient(135deg, #8B0000 0%, #C8102E 100%);
      color: #ffffff;
      padding: 20px 24px;
      border-radius: 8px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 18px;
      box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
    }
    .header-left .org-title {
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 1px;
      color: #FFE4E6;
      text-transform: uppercase;
    }
    .header-left .sheet-title {
      font-size: 24px;
      font-weight: 800;
      margin-top: 2px;
      letter-spacing: -0.5px;
    }
    .header-left .meta-date {
      font-size: 11px;
      color: #FECDD3;
      margin-top: 4px;
    }
    .header-right {
      text-align: right;
    }
    .role-badge {
      display: inline-block;
      background: rgba(255, 255, 255, 0.22);
      border: 1px solid rgba(255, 255, 255, 0.4);
      padding: 6px 14px;
      border-radius: 20px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: #ffffff;
      text-transform: uppercase;
    }
    .section-card {
      background: #ffffff;
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      margin-bottom: 14px;
      overflow: hidden;
      page-break-inside: avoid;
    }
    .section-header {
      background: #F8FAFC;
      border-bottom: 1px solid #E2E8F0;
      padding: 10px 16px;
      font-size: 13px;
      font-weight: 700;
      color: #8B0000;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .section-body {
      padding: 14px 16px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px 24px;
    }
    .grid-3 {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 10px 16px;
    }
    .field-item {
      display: flex;
      flex-direction: column;
    }
    .field-label {
      font-size: 10.5px;
      font-weight: 600;
      color: #64748B;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      margin-bottom: 2px;
    }
    .field-value {
      font-size: 13px;
      font-weight: 600;
      color: #0F172A;
      word-break: break-word;
    }
    .about-box {
      background: #F8FAFC;
      border-left: 3px solid #8B0000;
      padding: 10px 14px;
      margin-top: 12px;
      border-radius: 0 6px 6px 0;
    }
    .about-title {
      font-size: 11px;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    .about-text {
      font-size: 12.5px;
      color: #334155;
      line-height: 1.5;
      white-space: pre-line;
    }
    .tag-container {
      margin-top: 10px;
    }
    .tag-chip {
      display: inline-block;
      background: #F1F5F9;
      color: #334155;
      border: 1px solid #CBD5E1;
      padding: 3px 8px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 500;
      margin-right: 6px;
      margin-top: 4px;
    }
    .insight-card {
      background: #FFF7ED;
      border: 1px solid #FED7AA;
      border-radius: 6px;
      padding: 10px 14px;
      margin-top: 8px;
    }
    .insight-title {
      font-size: 11px;
      font-weight: 700;
      color: #C2410C;
      text-transform: uppercase;
      margin-bottom: 3px;
    }
    .insight-desc {
      font-size: 12.5px;
      color: #431407;
      font-weight: 500;
    }
    .footer {
      margin-top: 20px;
      padding-top: 10px;
      border-top: 1px solid #E2E8F0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: #94A3B8;
      page-break-inside: avoid;
    }
  </style>
</head>
<body>
  <!-- Header Banner -->
  <div class="header-banner">
    <div class="header-left">
      <div class="org-title">Brahmin Business Connect (BBCN)</div>
      <div class="sheet-title">Member Bio Sheet</div>
      <div class="meta-date">B-2-B Profile & Referral Dossier • Generated: ${nowStr}</div>
    </div>
    <div class="header-right">
      <div class="role-badge">${roleStr}</div>
      <div style="font-size: 12px; margin-top: 6px; color: #FFE4E6; font-weight: 600;">
        Chapter: ${chName}
      </div>
    </div>
  </div>

  <!-- Section 1: Personal & Membership Details -->
  <div class="section-card">
    <div class="section-header">1. Personal &amp; Membership Profile</div>
    <div class="section-body">
      <div class="grid-2">
        <div class="field-item">
          <span class="field-label">Full Name</span>
          <span class="field-value">${cleanName}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Mobile Phone</span>
          <span class="field-value">${escapeHtml(user.phone || '-')}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Email Address</span>
          <span class="field-value">${escapeHtml(user.email || '-')}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Date of Birth</span>
          <span class="field-value">${escapeHtml(user.dateOfBirth || '-')}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Chapter</span>
          <span class="field-value">${chName}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Chapter Role</span>
          <span class="field-value">${roleStr}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Location (City, State)</span>
          <span class="field-value">${locStr || '-'}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Inducted / Sponsored By</span>
          <span class="field-value">${escapeHtml(user.sponsoredByName || user.sponsoredBy || 'Direct')}</span>
        </div>
      </div>
    </div>
  </div>

  <!-- Section 2: Business & Enterprise Information -->
  <div class="section-card">
    <div class="section-header">2. Business &amp; Enterprise Information</div>
    <div class="section-body">
      <div class="grid-2">
        <div class="field-item">
          <span class="field-label">Business / Company Name</span>
          <span class="field-value" style="font-size: 14px; color: #8B0000;">
            ${escapeHtml(user.businessName || '-')}
          </span>
        </div>
        <div class="field-item">
          <span class="field-label">Business Cluster</span>
          <span class="field-value">${escapeHtml(user.businessCategory || '-')}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Core Specialty / Service</span>
          <span class="field-value">${primaryService}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Company Type</span>
          <span class="field-value">${escapeHtml(user.companyType || 'Not specified')}</span>
        </div>
        <div class="field-item" style="grid-column: 1 / -1;">
          <span class="field-label">Business Address &amp; Area</span>
          <span class="field-value">
            ${escapeHtml([user.businessAddress, user.businessArea].filter(Boolean).join(', ') || '-')}
          </span>
        </div>
        ${
          user.services && user.services.length > 1
            ? `<div class="field-item" style="grid-column: 1 / -1;">
                <span class="field-label">Additional Services Offered</span>
                <span class="field-value">${escapeHtml(user.services.slice(1).join(', '))}</span>
              </div>`
            : ''
        }
      </div>

      ${
        user.businessDescription
          ? `<div class="about-box">
              <div class="about-title">About Business &amp; Value Proposition</div>
              <div class="about-text">${escapeHtml(user.businessDescription)}</div>
            </div>`
          : ''
      }

      ${
        user.businessTags && user.businessTags.length > 0
          ? `<div class="tag-container">
              <span class="field-label" style="display: block; margin-bottom: 4px;">Keywords / Business Tags</span>
              ${user.businessTags.map((tag) => `<span class="tag-chip">${escapeHtml(tag)}</span>`).join('')}
            </div>`
          : ''
      }
    </div>
  </div>

  <!-- Section 3: Digital & Social Connect -->
  <div class="section-card">
    <div class="section-header">3. Digital &amp; Social Connect</div>
    <div class="section-body">
      <div class="grid-2">
        <div class="field-item">
          <span class="field-label">WhatsApp Number</span>
          <span class="field-value">${escapeHtml(user.socialLinks?.whatsapp || user.phone || '-')}</span>
        </div>
        <div class="field-item">
          <span class="field-label">LinkedIn Profile</span>
          <span class="field-value">${escapeHtml(user.socialLinks?.linkedin || '-')}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Instagram Handle</span>
          <span class="field-value">${escapeHtml(user.socialLinks?.instagram || '-')}</span>
        </div>
        <div class="field-item">
          <span class="field-label">Facebook Profile</span>
          <span class="field-value">${escapeHtml(user.socialLinks?.facebook || '-')}</span>
        </div>
        ${
          user.socialLinks?.google
            ? `<div class="field-item" style="grid-column: 1 / -1;">
                <span class="field-label">Google Business Profile</span>
                <span class="field-value">${escapeHtml(user.socialLinks.google)}</span>
              </div>`
            : ''
        }
      </div>
    </div>
  </div>

  <!-- Section 4: Referral Triggers & B2B Strategy (if available) -->
  ${
    hasLegacyNotes
      ? `<div class="section-card">
          <div class="section-header">4. Referral Triggers &amp; Background Notes</div>
          <div class="section-body">
            <div class="grid-2">
              ${
                bio.yearsInBusiness
                  ? `<div class="field-item">
                      <span class="field-label">Years in Business</span>
                      <span class="field-value">${escapeHtml(bio.yearsInBusiness)}</span>
                    </div>`
                  : ''
              }
              ${
                bio.previousJobs
                  ? `<div class="field-item">
                      <span class="field-label">Previous Experience</span>
                      <span class="field-value">${escapeHtml(bio.previousJobs)}</span>
                    </div>`
                  : ''
              }
              ${
                bio.hobbies
                  ? `<div class="field-item">
                      <span class="field-label">Hobbies &amp; Interests</span>
                      <span class="field-value">${escapeHtml(bio.hobbies)}</span>
                    </div>`
                  : ''
              }
              ${
                tops.idealReferral
                  ? `<div class="field-item">
                      <span class="field-label">Target Ideal Referral / Client</span>
                      <span class="field-value">${escapeHtml(tops.idealReferral)}</span>
                    </div>`
                  : ''
              }
              ${
                tops.topProduct
                  ? `<div class="field-item">
                      <span class="field-label">Top Product / Service</span>
                      <span class="field-value">${escapeHtml(tops.topProduct)}</span>
                    </div>`
                  : ''
              }
              ${
                tops.goldenGoose
                  ? `<div class="field-item">
                      <span class="field-label">Golden Goose Referral Partner</span>
                      <span class="field-value">${escapeHtml(tops.goldenGoose)}</span>
                    </div>`
                  : ''
              }
              ${
                gains.goals
                  ? `<div class="field-item">
                      <span class="field-label">Primary Goals (GAINS)</span>
                      <span class="field-value">${escapeHtml(gains.goals)}</span>
                    </div>`
                  : ''
              }
              ${
                gains.skills
                  ? `<div class="field-item">
                      <span class="field-label">Core Skills (GAINS)</span>
                      <span class="field-value">${escapeHtml(gains.skills)}</span>
                    </div>`
                  : ''
              }
            </div>

            ${
              bio.burningDesire
                ? `<div class="insight-card">
                    <div class="insight-title">🔥 Core Burning Desire</div>
                    <div class="insight-desc">${escapeHtml(bio.burningDesire)}</div>
                  </div>`
                : ''
            }
            ${
              bio.secretToSuccess
                ? `<div class="insight-card" style="background: #F0FDF4; border-color: #BBF7D0;">
                    <div class="insight-title" style="color: #15803D;">🔑 Key to Success</div>
                    <div class="insight-desc" style="color: #14532D;">${escapeHtml(bio.secretToSuccess)}</div>
                  </div>`
                : ''
            }
          </div>
        </div>`
      : ''
  }

  <!-- Footer -->
  <div class="footer">
    <div>Brahmin Business Connect (BBCN) • B2B Networking Platform</div>
    <div>Confidential • For BBCN Member 1-to-1 Meetings</div>
  </div>
</body>
</html>`;
}

/**
 * Attempts to export and share a PDF file natively if expo-print and expo-sharing
 * are compiled into the currently running mobile binary.
 * Returns true if successful, false if the native modules are not available in this build.
 */
async function tryNativePdfExport(html: string, userName: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const Print = await import('expo-print');
    const Sharing = await import('expo-sharing');

    if (!Print?.printToFileAsync || !Sharing?.shareAsync || !Sharing?.isAvailableAsync) {
      return false;
    }

    const isAvailable = await Sharing.isAvailableAsync();
    if (!isAvailable) {
      return false;
    }

    const { uri } = await Print.printToFileAsync({
      html,
      base64: false,
    });

    await Sharing.shareAsync(uri, {
      UTI: '.pdf',
      mimeType: 'application/pdf',
      dialogTitle: `BBCN Bio Sheet - ${userName}`,
    });
    return true;
  } catch (err) {
    console.warn('[BioSheetPdf] Native PDF/Sharing module not available in this APK build:', err);
    return false;
  }
}

/**
 * Downloads or shares the member's profile information as a PDF / Bio Sheet dossier.
 * - On Web: Opens the browser print-to-PDF dialog.
 * - On native mobile: Uses native PDF generator if present in the APK, otherwise
 *   gracefully shares the full member dossier via native Share sheet (WhatsApp/Email/Notes).
 */
export async function downloadBioSheetPdf(user: User, chapterName?: string): Promise<void> {
  if (!user) {
    Alert.alert('Error', 'No user profile information found.');
    return;
  }

  try {
    const html = generateBioSheetHtml(user, chapterName);

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') {
        const printWindow = window.open('', '_blank');
        if (printWindow) {
          printWindow.document.write(html);
          printWindow.document.close();
          printWindow.focus();
          setTimeout(() => {
            printWindow.print();
          }, 300);
          return;
        }
        if (typeof window.print === 'function') {
          window.print();
          return;
        }
      }
      return;
    }

    // Attempt native PDF export if supported by installed APK binary
    const exportedNatively = await tryNativePdfExport(html, user.name || 'Member');
    if (exportedNatively) {
      return;
    }

    // This installed build lacks the native PDF modules (they ship only in a new store build, not OTA).
    const shareText = () =>
      Share.share({
        title: `BBCN Member Bio Sheet - ${user.name || 'Member'}`,
        message: generateBioSheetTextSummary(user, chapterName),
      }).catch(() => {});
    Alert.alert(
      'PDF needs the latest app',
      'Update Brahmin Connect from the Play Store to download the Bio Sheet as a PDF. You can share it as text for now.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Share as text', onPress: shareText },
      ],
    );
  } catch (err) {
    console.error('Failed to generate/share bio sheet:', err);
    Alert.alert('Bio Sheet', 'Failed to share Bio Sheet. Please try again.');
  }
}

/**
 * Formats a plain text bio sheet summary for WhatsApp / SMS / messaging share.
 */
export function generateBioSheetTextSummary(user: User, chapterName?: string): string {
  const lines: string[] = [];
  lines.push(`*BBCN MEMBER BIO SHEET*`);
  lines.push(`━━━━━━━━━━━━━━━━━━━━━`);
  lines.push(`*${user.name || 'Member'}*`);
  if (user.businessName) lines.push(`🏢 *Business:* ${user.businessName}`);
  if (user.businessCategory) lines.push(`🏷️ *Cluster:* ${user.businessCategory}`);
  const cat = user.category || (user.services && user.services[0]);
  if (cat) lines.push(`💼 *Category/Service:* ${cat}`);
  if (user.phone) lines.push(`📞 *Phone:* ${user.phone}`);
  if (user.email) lines.push(`✉️ *Email:* ${user.email}`);
  const ch = chapterName || user.chapterName || user.chapterId;
  if (ch) lines.push(`🏛️ *Chapter:* ${ch}`);
  if (user.leadershipRole || user.role) {
    const role = (user.leadershipRole || user.role || '').replace(/_/g, ' ').toUpperCase();
    lines.push(`🎖️ *Role:* ${role}`);
  }
  const city = user.location?.city || user.city;
  const state = user.location?.state;
  if (city || state) {
    lines.push(`📍 *Location:* ${[city, state].filter(Boolean).join(', ')}`);
  }
  if (user.sponsoredByName || user.sponsoredBy) {
    lines.push(`🤝 *Sponsored By:* ${user.sponsoredByName || user.sponsoredBy}`);
  }

  if (user.businessDescription) {
    lines.push(``);
    lines.push(`*About Business:*`);
    lines.push(user.businessDescription);
  }

  if (user.businessAddress) {
    lines.push(`📍 *Address:* ${user.businessAddress}`);
  }

  if (user.services && user.services.length > 1) {
    lines.push(`🛠️ *Additional Services:* ${user.services.slice(1).join(', ')}`);
  }

  if (user.businessTags && user.businessTags.length > 0) {
    lines.push(`🏷️ *Keywords:* ${user.businessTags.join(', ')}`);
  }

  // Social Links
  const links = user.socialLinks;
  if (links && (links.whatsapp || links.linkedin || links.instagram || links.facebook || links.google)) {
    lines.push(``);
    lines.push(`*Connect Online:*`);
    if (links.whatsapp) lines.push(`• WhatsApp: https://wa.me/${links.whatsapp.replace(/[^0-9]/g, '')}`);
    if (links.linkedin) lines.push(`• LinkedIn: ${links.linkedin}`);
    if (links.instagram) lines.push(`• Instagram: ${links.instagram}`);
    if (links.facebook) lines.push(`• Facebook: ${links.facebook}`);
    if (links.google) lines.push(`• Google: ${links.google}`);
  }

  // Legacy Bio Sheet triggers if present
  const bio = user.bioSheet;
  if (bio) {
    if (bio.yearsInBusiness || bio.previousJobs || bio.hobbies || bio.burningDesire || bio.secretToSuccess) {
      lines.push(``);
      lines.push(`*Background & Philosophy:*`);
      if (bio.yearsInBusiness) lines.push(`• Years in Business: ${bio.yearsInBusiness}`);
      if (bio.previousJobs) lines.push(`• Previous Experience: ${bio.previousJobs}`);
      if (bio.hobbies) lines.push(`• Hobbies: ${bio.hobbies}`);
      if (bio.burningDesire) lines.push(`• Burning Desire: ${bio.burningDesire}`);
      if (bio.secretToSuccess) lines.push(`• Key to Success: ${bio.secretToSuccess}`);
    }
    if (bio.tops?.idealReferral || bio.tops?.topProduct || bio.tops?.goldenGoose) {
      lines.push(``);
      lines.push(`*Referral Opportunities (TOPS):*`);
      if (bio.tops.idealReferral) lines.push(`• Ideal Referral: ${bio.tops.idealReferral}`);
      if (bio.tops.topProduct) lines.push(`• Top Product: ${bio.tops.topProduct}`);
      if (bio.tops.goldenGoose) lines.push(`• Golden Goose: ${bio.tops.goldenGoose}`);
    }
    if (bio.gains?.goals || bio.gains?.accomplishments || bio.gains?.skills) {
      lines.push(``);
      lines.push(`*GAINS Profile:*`);
      if (bio.gains.goals) lines.push(`• Goals: ${bio.gains.goals}`);
      if (bio.gains.accomplishments) lines.push(`• Accomplishments: ${bio.gains.accomplishments}`);
      if (bio.gains.skills) lines.push(`• Skills: ${bio.gains.skills}`);
    }
  }

  lines.push(``);
  lines.push(`━━━━━━━━━━━━━━━━━━━━━`);
  lines.push(`Shared via Brahmin Business Connect (BBCN)`);
  return lines.join('\n');
}
