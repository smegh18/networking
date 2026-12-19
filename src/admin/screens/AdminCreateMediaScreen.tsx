import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image as RNImage,
  Modal,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminTabFilter } from '../components/ui/AdminTabFilter';
import { AdminFormField, AdminDropdownField } from '../components/ui/AdminFormField';
import { Button } from '../../components/ui/Button';
import { colors, spacing, typography, borderRadius } from '../../theme';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';
import { User, Chapter } from '../../types';

// Web specific downloading
const downloadWebImage = (dataUrl: string, filename: string) => {
  if (Platform.OS === 'web') {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
};

// Web image loading
const loadWebImage = (src: string): Promise<HTMLImageElement> => {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
};

type Props = any;
type TemplateType = 'know_my_business' | 'presentation' | 'sponsor' | 'business_meet' | 'birthday';

const AdminCreateMediaScreen: React.FC<Props> = ({ navigation }) => {
  const [activeTab, setActiveTab] = useState<'template' | 'history'>('template');
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateType | null>(null);
  const [selectedUserId, setSelectedUserId] = useState('');

  const { items: users } = useAdminUsers();
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');

  // History state
  const [history, setHistory] = useState<any[]>([]);

  const [formData, setFormData] = useState({
    // Common
    chapterLogo: null as string | null,
    cityName: '',
    businessName: '',
    personName: '',
    personPhoto: null as string | null,
    businessLogo: null as string | null,
    dateText: '04 June 2026',

    // Know My Business specific
    businessAddress: '',
    visitingHoursText: '10:00 AM to 05:00 PM',

    // Presentation specific
    contactNumber: '+91 81410 87087',
    services: [
      'ALL TYPES OF BLOOD TESTS',
      'FULL BODY CHECK-UPS',
      'GENETIC TESTING',
      'ALLERGY TESTING',
      'PREVENTIVE HEALTH PACKAGES',
    ] as string[],
    specificAsks: [
      'HR Managers',
      'Company Owners',
      'Insurance Advisors',
      'Doctors',
      'Fitness Trainers',
      'Dieticians',
      'Pharmacists',
      'Schools & Colleges',
    ] as string[],
    chiefGuests: [
      { name: 'CHINMAY TRIVEDI', designation: 'PRESIDENT' },
      { name: 'PURURVA BHATT', designation: 'VICE PRESIDENT' },
      { name: 'DHWALIN SHUKLA', designation: 'SECRETARY TRESURER' },
      { name: 'PRIYA RAVAL', designation: 'LEAD VISITOR HOST' },
    ] as Array<{ name: string; designation: string }>,

    // Sponsor specific
    dayOfWeekText: 'Thursday',
    eventTimeText: '06 : 00 PM to 09 : 30 PM',

    // Business Meet specific
    meetBanner: null as string | null,
    meetNumber: '6',
    speaker1Name: 'Ms. Disha Joshi',
    speaker1Company: 'Niya Gifting Solutions',
    speaker1Photo: null as string | null,
    speaker2Name: 'Mr. Dipesh Desai',
    speaker2Company: 'FunDigitz',
    speaker2Photo: null as string | null,
    meetDateText: '13th August',
    meetDayOfWeek: 'Thursday',
    meetTimeText: '07 : 30 AM TO 10 : 00 AM',
    venueName: 'Dil Se Re Restaurant',
    venueAddress: '2nd Floor, Imperial Mall, Hazira - Adajan Rd, above Star Bazar, Adajan Gam, Adajan, Surat, Gujarat 395009',
    meetingFees: 'Rs.700/-',
    paymentQr: null as string | null,
    sponsorLogos: [null, null, null, null, null, null] as (string | null)[],
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedImageUrl, setGeneratedImageUrl] = useState<string | null>(null);

  const handleUserSelect = (uid: string) => {
    setSelectedUserId(uid);
    const user = users.find((u) => u.uid === uid);
    if (user) {
      const chapter = chapters.find((c) => c.id === user.chapterId);

      // Chapter leaders for presentation template
      const chapterUsers = users.filter((u) => u.chapterId === user.chapterId);
      const pres = chapterUsers.find((u) => u.leadershipRole === 'president');
      const vp = chapterUsers.find((u) => u.leadershipRole === 'vice_president');
      const sec = chapterUsers.find((u) => u.leadershipRole === 'secretary_treasurer');
      const lvh = chapterUsers.find((u) => u.leadershipRole === 'lead_visitor_host');

      const userServices = Array.isArray(user.services) && user.services.length > 0
        ? user.services.slice(0, 5)
        : [
            'ALL TYPES OF BLOOD TESTS',
            'FULL BODY CHECK-UPS',
            'GENETIC TESTING',
            'ALLERGY TESTING',
            'PREVENTIVE HEALTH PACKAGES',
          ];

      setFormData((prev) => ({
        ...prev,
        chapterLogo: (chapter as any)?.logo || prev.chapterLogo || null,
        cityName: chapter?.location?.city || prev.cityName || '',
        businessName: user.businessName || prev.businessName || '',
        personName: user.name || prev.personName || '',
        personPhoto: user.photoURL || prev.personPhoto || null,
        businessLogo: user.businessPhotos?.[0] || prev.businessLogo || null,
        businessAddress: user.businessAddress || prev.businessAddress || '',
        contactNumber: user.phone || prev.contactNumber || '+91 81410 87087',
        speaker1Name: user.name || prev.speaker1Name,
        speaker1Company: user.businessName || prev.speaker1Company,
        speaker1Photo: user.photoURL || prev.speaker1Photo,
        services: userServices.length === 5 ? userServices : [...userServices, ...Array(5 - userServices.length).fill('')].slice(0, 5),
        chiefGuests: [
          { name: pres?.name || prev.chiefGuests[0]?.name || 'CHINMAY TRIVEDI', designation: 'PRESIDENT' },
          { name: vp?.name || prev.chiefGuests[1]?.name || 'PURURVA BHATT', designation: 'VICE PRESIDENT' },
          { name: sec?.name || prev.chiefGuests[2]?.name || 'DHWALIN SHUKLA', designation: 'SECRETARY TRESURER' },
          { name: lvh?.name || prev.chiefGuests[3]?.name || 'PRIYA RAVAL', designation: 'LEAD VISITOR HOST' },
        ],
      }));
    }
  };

  const handlePickImage = async (field: string) => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 1,
    });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const uri = result.assets[0].uri;
      if (field.startsWith('sponsorLogo_')) {
        const idx = parseInt(field.replace('sponsorLogo_', ''), 10);
        setFormData((prev) => {
          const next = [...prev.sponsorLogos];
          next[idx] = uri;
          return { ...prev, sponsorLogos: next };
        });
      } else {
        setFormData((prev) => ({
          ...prev,
          [field]: uri,
        }));
      }
    }
  };

  const handleServiceChange = (text: string, index: number) => {
    setFormData((prev) => {
      const next = [...prev.services];
      next[index] = text;
      return { ...prev, services: next };
    });
  };

  const handleSpecificAskChange = (text: string, index: number) => {
    setFormData((prev) => {
      const next = [...prev.specificAsks];
      next[index] = text;
      return { ...prev, specificAsks: next };
    });
  };

  const handleChiefGuestChange = (field: 'name' | 'designation', text: string, index: number) => {
    setFormData((prev) => {
      const next = [...prev.chiefGuests];
      next[index] = { ...next[index], [field]: text };
      return { ...prev, chiefGuests: next };
    });
  };

  const handleGenerate = async () => {
    if (Platform.OS !== 'web') {
      alert('Generation is only supported on web currently.');
      return;
    }

    setIsGenerating(true);
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not get canvas context');

      // Helper function to draw text
      const drawText = (
        text: string,
        x: number,
        y: number,
        font: string,
        align: CanvasTextAlign,
        color: string,
        baseline: CanvasTextBaseline = 'top'
      ) => {
        if (!text) return;
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.textBaseline = baseline;
        ctx.fillText(text, x, y);
      };

      const wrapText = (
        text: string,
        x: number,
        y: number,
        maxWidth: number,
        lineHeight: number,
        align: CanvasTextAlign,
        color: string,
        font: string
      ) => {
        if (!text) return;
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.textBaseline = 'top';
        const words = text.split(' ');
        let line = '';
        let currentY = y;
        for (let n = 0; n < words.length; n++) {
          const testLine = line + words[n] + ' ';
          const metrics = ctx.measureText(testLine);
          if (metrics.width > maxWidth && n > 0) {
            ctx.fillText(line.trim(), x, currentY);
            line = words[n] + ' ';
            currentY += lineHeight;
          } else {
            line = testLine;
          }
        }
        ctx.fillText(line.trim(), x, currentY);
      };

      const drawBulletPoint = (
        bullet: string,
        text: string,
        x: number,
        y: number,
        maxWidth: number,
        lineHeight: number,
        font: string,
        color: string
      ) => {
        if (!text) return;
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        const bulletStr = bullet + ' ';
        const bulletW = ctx.measureText(bulletStr).width;
        ctx.fillText(bulletStr, x, y);

        const words = text.split(' ');
        let line = '';
        let currentY = y;
        let isFirstLine = true;

        for (let n = 0; n < words.length; n++) {
          const testLine = line + words[n] + ' ';
          const metrics = ctx.measureText(testLine);
          const limit = isFirstLine ? maxWidth - bulletW : maxWidth;
          if (metrics.width > limit && n > 0) {
            ctx.fillText(line.trim(), isFirstLine ? x + bulletW : x, currentY);
            line = words[n] + ' ';
            currentY += lineHeight;
            isFirstLine = false;
          } else {
            line = testLine;
          }
        }
        ctx.fillText(line.trim(), isFirstLine ? x + bulletW : x, currentY);
      };

      // Helper function to draw image rect
      const drawImageRect = async (
        src: string | null,
        x: number,
        y: number,
        w: number,
        h: number,
        isRound: boolean = false,
        mode: 'cover' | 'contain' = 'cover',
        alignRight: boolean = false,
        cornerRad: number = 0
      ) => {
        if (!src) return;
        try {
          const img = await loadWebImage(src);
          ctx.save();
          if (isRound) {
            ctx.beginPath();
            ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
            ctx.closePath();
            ctx.clip();
          } else if (cornerRad > 0 && typeof (ctx as any).roundRect === 'function') {
            ctx.beginPath();
            (ctx as any).roundRect(x, y, w, h, cornerRad);
            ctx.closePath();
            ctx.clip();
          } else {
            ctx.beginPath();
            ctx.rect(x, y, w, h);
            ctx.clip();
          }

          let scale: number;
          if (mode === 'cover') {
            scale = Math.max(w / img.width, h / img.height);
          } else {
            scale = Math.min(w / img.width, h / img.height);
          }

          const dw = img.width * scale;
          const dh = img.height * scale;
          let dx = x + (w - dw) / 2;
          const dy = y + (h - dh) / 2;

          if (alignRight && mode === 'contain') {
            dx = x + (w - dw);
          }

          ctx.drawImage(img, dx, dy, dw, dh);
          ctx.restore();
        } catch (err) {
          console.error('Failed to draw image', src, err);
        }
      };

      // Superscript date renderer
      const drawDateWithSuperscript = (
        dateStr: string,
        x: number,
        y: number,
        mainSize: number,
        superSize: number,
        numColor: string,
        superColor: string = numColor,
        fsFn: (val: number) => number,
        pxFn: (val: number) => number
      ) => {
        const match = dateStr.match(/^(\d+)(st|nd|rd|th)?$/i);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        if (match) {
          const num = match[1];
          let suff = match[2];
          if (!suff) {
            const d = parseInt(num, 10);
            if (d === 1 || d === 21 || d === 31) suff = 'st';
            else if (d === 2 || d === 22) suff = 'nd';
            else if (d === 3 || d === 23) suff = 'rd';
            else suff = 'th';
          }
          ctx.font = `bold ${fsFn(mainSize)}px serif`;
          const numW = ctx.measureText(num).width;
          ctx.font = `bold ${fsFn(superSize)}px serif`;
          const suffW = ctx.measureText(suff).width;
          const totalW = numW + suffW;
          const startX = x - totalW / 2;

          ctx.fillStyle = numColor;
          ctx.font = `bold ${fsFn(mainSize)}px serif`;
          ctx.fillText(num, startX, y);

          ctx.fillStyle = superColor;
          ctx.font = `bold ${fsFn(superSize)}px serif`;
          ctx.fillText(suff, startX + numW + pxFn(2), y - fsFn(mainSize) * 0.42);
        } else {
          ctx.fillStyle = numColor;
          ctx.font = `bold ${fsFn(mainSize)}px serif`;
          ctx.textAlign = 'center';
          ctx.fillText(dateStr, x, y);
        }
      };

      // ==========================================
      // TEMPLATE 1: KNOW MY BUSINESS
      // ==========================================
      if (selectedTemplate === 'know_my_business') {
        const templateAsset = require('../../../assets/template_know_my_business.png');
        const templateUri = typeof templateAsset === 'string' ? templateAsset : templateAsset.uri || templateAsset.default;
        const baseImg = await loadWebImage(templateUri);

        canvas.width = baseImg.width;
        canvas.height = baseImg.height;
        const W = canvas.width;
        const H = canvas.height;

        ctx.drawImage(baseImg, 0, 0, W, H);

        const sx = W / 1080;
        const sy = H / 1080;
        const s = Math.min(sx, sy);
        const px = (val: number) => val * sx;
        const py = (val: number) => val * sy;
        const fs = (val: number) => val * s;

        // Top Right: Chapter Logo and City
        await drawImageRect(formData.chapterLogo, px(740), py(25), px(300), py(80), false, 'contain', true);

        if (formData.cityName) {
          ctx.font = `bold ${fs(36)}px sans-serif`;
          const cityWidth = ctx.measureText(formData.cityName).width;
          const paddingX = px(20);
          const paddingY = py(10);
          const rectW = cityWidth + paddingX * 2;
          const rectH = fs(36) + paddingY * 2;
          const rectX = px(1040) - rectW;
          const rectY = py(105);

          ctx.fillStyle = '#003366';
          ctx.beginPath();
          (ctx as any).roundRect(rectX, rectY, rectW, rectH, px(10));
          ctx.fill();

          drawText(formData.cityName, rectX + rectW / 2, rectY + rectH / 2, `bold ${fs(36)}px sans-serif`, 'center', '#ffffff', 'middle');
        }

        // Bottom Right: Date and Visiting Hours
        const dateParts = formData.dateText.trim().split(' ');
        let dateNum = dateParts[0] || '';
        const dateMonthYear = dateParts.slice(1).join(' ');

        drawDateWithSuperscript(dateNum, px(915), py(730), 80, 40, '#004080', '#004080', fs, px);
        drawText(dateMonthYear, px(915), py(790), `bold ${fs(32)}px sans-serif`, 'center', '#b71c1c', 'middle');

        const visitingText = `Members can visit any time between ${formData.visitingHoursText}`;
        wrapText(visitingText, px(915), py(880), px(260), py(35), 'center', '#003366', `bold ${fs(22)}px sans-serif`);

        // Bottom Middle: Person Name, Business Name
        drawText(formData.personName, px(540), py(890), `normal ${fs(48)}px serif`, 'center', '#ffffff', 'middle');
        drawText(formData.businessName, px(540), py(950), `normal ${fs(32)}px serif`, 'center', '#ffffff', 'middle');

        // Bottom Left: Business Address
        wrapText(formData.businessAddress, px(165), py(925), px(260), py(35), 'center', '#003366', `bold ${fs(22)}px sans-serif`);

        // Photo (Bottom Middle)
        await drawImageRect(formData.personPhoto, px(330), py(460), px(420), py(400), false, 'cover');

        // Logo (Bottom Left)
        await drawImageRect(formData.businessLogo, px(50), py(665), px(230), py(160), false, 'contain');
      }

      // ==========================================
      // TEMPLATE 2: PRESENTATION SPEAKER
      // ==========================================
      if (selectedTemplate === 'presentation') {
        const templateAsset = require('../../../assets/template_presentation.png');
        const templateUri = typeof templateAsset === 'string' ? templateAsset : templateAsset.uri || templateAsset.default;
        const baseImg = await loadWebImage(templateUri);

        canvas.width = baseImg.width;
        canvas.height = baseImg.height;
        const W = canvas.width;
        const H = canvas.height;

        ctx.drawImage(baseImg, 0, 0, W, H);

        const sx = W / 1254;
        const sy = H / 1254;
        const s = Math.min(sx, sy);
        const px = (val: number) => val * sx;
        const py = (val: number) => val * sy;
        const fs = (val: number) => val * s;

        // 1. Top Right: Chapter Logo & City Name
        await drawImageRect(formData.chapterLogo, px(920), py(25), px(290), py(155), false, 'contain', false);

        if (formData.cityName) {
          drawText(formData.cityName.toUpperCase(), px(1066), py(216), `bold ${fs(30)}px sans-serif`, 'center', '#ffffff', 'middle');
        }

        // 2. Services (Left Column) - 5 bullet points with ▶ arrow
        const validServices = formData.services.filter((s) => s && s.trim());
        const serviceStartY = py(470);
        const serviceSpacing = py(65);
        validServices.slice(0, 5).forEach((serviceText, idx) => {
          const itemY = serviceStartY + idx * serviceSpacing;
          drawBulletPoint('▶', serviceText.toUpperCase(), px(48), itemY, px(285), py(26), `bold ${fs(20)}px sans-serif`, '#0f2d59');
        });

        // 3. Middle Column (Photo, Name, Business Name, Contact Number)
        if (formData.personPhoto) {
          await drawImageRect(formData.personPhoto, px(387), py(290), px(480), py(530), false, 'contain');
        }

        if (formData.personName) {
          drawText(formData.personName.toUpperCase(), px(627), py(888), `bold ${fs(40)}px serif`, 'center', '#ffffff', 'middle');
        }

        if (formData.businessName) {
          let bName = formData.businessName.trim();
          if (!bName.startsWith('(')) bName = `(${bName})`;
          drawText(bName.toUpperCase(), px(627), py(954), `normal ${fs(28)}px serif`, 'center', '#ffffff', 'middle');
        }

        if (formData.contactNumber) {
          drawText(formData.contactNumber, px(627), py(1025), `bold ${fs(32)}px sans-serif`, 'center', '#ffffff', 'middle');
        }

        // 4. Specific Ask (Right Column) - Up to 8 points
        const validAsks = formData.specificAsks.filter((a) => a && a.trim());
        const askStartY = py(460);
        const askMaxH = py(350);
        const askCount = Math.min(validAsks.length, 8);
        const askSpacing = askCount > 0 ? Math.min(py(42), askMaxH / askCount) : py(42);
        validAsks.slice(0, 8).forEach((askText, idx) => {
          const cleanText = askText.trim().replace(/^\d+[\.\)]\s*/, '');
          const itemY = askStartY + idx * askSpacing;
          const lineStr = `${idx + 1}. ${cleanText}`;
          drawText(lineStr, px(925), itemY, `bold ${fs(20)}px sans-serif`, 'left', '#0f2d59', 'top');
        });

        // 5. Date Box (Bottom Right)
        const dateParts = formData.dateText.trim().split(' ');
        let dateNum = dateParts[0] || '';
        const dateMonthYear = dateParts.slice(1).join(' ');
        drawDateWithSuperscript(dateNum, px(1092), py(920), 82, 40, '#003366', '#b71c1c', fs, px);
        drawText(dateMonthYear, px(1092), py(985), `bold ${fs(34)}px sans-serif`, 'center', '#b71c1c', 'middle');

        // 6. Bottom Blue Strip (Chief Guests - up to 4)
        const colCenters = [px(186.5), px(499.5), px(754.5), px(1068.5)];
        formData.chiefGuests.slice(0, 4).forEach((guest, idx) => {
          if (!guest || (!guest.name && !guest.designation)) return;
          const colX = colCenters[idx];
          if (guest.name) {
            drawText(guest.name.toUpperCase(), colX, py(1100), `bold ${fs(20)}px sans-serif`, 'center', '#ffffff', 'middle');
          }
          if (guest.designation) {
            let des = guest.designation.trim();
            if (!des.startsWith('(')) des = `(${des})`;
            drawText(des.toUpperCase(), colX, py(1138), `bold ${fs(16)}px sans-serif`, 'center', '#ffffff', 'middle');
          }
        });
      }

      // ==========================================
      // TEMPLATE 3: SUPPORT SPONSOR
      // ==========================================
      if (selectedTemplate === 'sponsor') {
        const templateAsset = require('../../../assets/template_sponsor.png');
        const templateUri = typeof templateAsset === 'string' ? templateAsset : templateAsset.uri || templateAsset.default;
        const baseImg = await loadWebImage(templateUri);

        canvas.width = baseImg.width;
        canvas.height = baseImg.height;
        const W = canvas.width;
        const H = canvas.height;

        ctx.drawImage(baseImg, 0, 0, W, H);

        const sx = W / 1122;
        const sy = H / 1402;
        const s = Math.min(sx, sy);
        const px = (val: number) => val * sx;
        const py = (val: number) => val * sy;
        const fs = (val: number) => val * s;

        // 1. Top Middle: Chapter Logo & City Name
        await drawImageRect(formData.chapterLogo, px(360), py(45), px(396), py(190), false, 'contain', false);

        if (formData.cityName) {
          drawText(formData.cityName.toUpperCase(), px(558), py(290), `bold ${fs(36)}px sans-serif`, 'center', '#ffffff', 'middle');
        }

        // 2. Company / Sponsor Logo (strictly inside white box, below SUPPORT - SPONSOR and above CHAPTER LAUNCHING EVENT)
        if (formData.businessLogo) {
          await drawImageRect(formData.businessLogo, px(310), py(540), px(505), py(315), false, 'contain', false);
        }

        // 3. Below Chapter Launching Event: Date on left, Time on right
        // Divider line
        ctx.strokeStyle = '#0f2d59';
        ctx.lineWidth = px(3);
        ctx.beginPath();
        ctx.moveTo(px(520), py(925));
        ctx.lineTo(px(520), py(1015));
        ctx.stroke();

        // Date (Left of divider)
        const dateParts = formData.dateText.trim().split(' ');
        let dayStr = dateParts[0] || '04';
        if (dayStr.length === 1) dayStr = '0' + dayStr;
        const monthStr = dateParts[1] || 'June';
        const yearStr = dateParts[2] || '2026';

        // Big day number (e.g. '04')
        drawText(dayStr, px(410), py(970), `bold ${fs(88)}px serif`, 'right', '#1a1a1a', 'middle');
        // Month & Year stacked
        drawText(monthStr, px(425), py(950), `bold ${fs(26)}px sans-serif`, 'left', '#1a1a1a', 'middle');
        drawText(yearStr, px(425), py(990), `bold ${fs(26)}px sans-serif`, 'left', '#1a1a1a', 'middle');

        // Day of Week & Time (Right of divider)
        drawText(formData.dayOfWeekText || 'Thursday', px(545), py(945), `bold ${fs(28)}px sans-serif`, 'left', '#1a1a1a', 'middle');

        // Pill background for time
        const pillW = px(330);
        const pillH = py(42);
        const pillX = px(540);
        const pillY = py(975);
        ctx.fillStyle = '#f1f1f1';
        ctx.strokeStyle = '#e0e0e0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        (ctx as any).roundRect(pillX, pillY, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.stroke();

        // Time text centered inside pill
        drawText(
          formData.eventTimeText || '06 : 00 PM to 09 : 30 PM',
          pillX + pillW / 2,
          pillY + pillH / 2,
          `bold ${fs(18)}px sans-serif`,
          'center',
          '#1a1a1a',
          'middle'
        );

        // 4. Bottom Left: Contact Number
        if (formData.contactNumber) {
          drawText(formData.contactNumber, px(105), py(1360), `bold ${fs(32)}px sans-serif`, 'left', '#1a1a1a', 'middle');
        }
      }

      // ==========================================
      // TEMPLATE 4: BUSINESS MEET
      // ==========================================
      if (selectedTemplate === 'business_meet') {
        const templateAsset = require('../../../assets/template_business_meet.png');
        const templateUri = typeof templateAsset === 'string' ? templateAsset : templateAsset.uri || templateAsset.default;
        const baseImg = await loadWebImage(templateUri);

        canvas.width = baseImg.width;
        canvas.height = baseImg.height;
        const W = canvas.width;
        const H = canvas.height;

        ctx.drawImage(baseImg, 0, 0, W, H);

        const sx = W / 1122;
        const sy = H / 1402;
        const s = Math.min(sx, sy);
        const px = (val: number) => val * sx;
        const py = (val: number) => val * sy;
        const fs = (val: number) => val * s;

        // 0. Meet number: the template has "6th" baked in (x:195..318, y:55..200).
        // For any other number, blend the background over it (each row fades between the colours
        // at its left and right edges, matching the template's gradient) and redraw in the same style.
        const meetNum = (formData.meetNumber || '').trim();
        if (meetNum && meetNum !== '6') {
          const x0 = Math.round(px(195)), x1 = Math.round(px(319));
          const y0 = Math.round(py(55)), y1 = Math.round(py(201));
          const patch = ctx.getImageData(x0 - 1, y0, x1 - x0 + 2, y1 - y0);
          const pw = patch.width, pd = patch.data;
          for (let y = 0; y < patch.height; y++) {
            const L = y * pw * 4, R = (y * pw + pw - 1) * 4;
            for (let x = 1; x < pw - 1; x++) {
              const t = x / (pw - 1), i = (y * pw + x) * 4;
              for (let k = 0; k < 3; k++) pd[i + k] = pd[L + k] * (1 - t) + pd[R + k] * t;
              pd[i + 3] = 255;
            }
          }
          ctx.putImageData(patch, x0 - 1, y0);

          const n = parseInt(meetNum, 10);
          const lastTwo = n % 100;
          const suffix = lastTwo >= 11 && lastTwo <= 13 ? 'th'
            : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';

          // Multi-digit numbers must stay clear of "BUSINESS MEET" (starts at x:322):
          // squeeze sideways first (down to 80%), then shrink if still too wide.
          let numSize = fs(150);
          const numFont = (size: number) => `900 ${size}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
          ctx.font = numFont(numSize);
          const maxNumW = px(100);
          const rawW = ctx.measureText(meetNum).width;
          let squeeze = 1;
          if (rawW > maxNumW) {
            squeeze = Math.max(0.8, maxNumW / rawW);
            if (rawW * squeeze > maxNumW) numSize *= maxNumW / (rawW * squeeze);
          }
          ctx.font = numFont(numSize);
          const numW = ctx.measureText(meetNum).width * squeeze;

          ctx.save();
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.translate(px(200), py(193));
          ctx.scale(squeeze, 1);
          const grad = ctx.createLinearGradient(0, py(85) - py(193), 0, py(195) - py(193));
          grad.addColorStop(0, '#E53935');
          grad.addColorStop(1, '#9B1B1B');
          ctx.fillStyle = grad;
          ctx.shadowColor = 'rgba(0,0,0,0.25)';
          ctx.shadowOffsetX = fs(2);
          ctx.shadowOffsetY = fs(3);
          ctx.shadowBlur = fs(4);
          ctx.fillText(meetNum, 0, 0);
          ctx.setTransform(1, 0, 0, 1, 0, 0);

          // Suffix sits just above the number's top edge (cap height ~0.72 of font size), as in the template.
          ctx.font = `900 ${fs(30)}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
          ctx.fillStyle = '#C62828';
          ctx.fillText(suffix, px(200) + numW + px(2), py(193) - numSize * 0.72 + fs(3));
          ctx.restore();
        }

        // 1. Top Right: Chapter Logo & City Name
        await drawImageRect(formData.chapterLogo, px(880), py(20), px(220), py(115), false, 'contain', false);

        if (formData.cityName) {
          drawText(formData.cityName.toUpperCase(), px(1002), py(159), `bold ${fs(22)}px sans-serif`, 'center', '#ffffff', 'middle');
        }

        // 2. Banner Image (between header and Feature Presentation)
        if (formData.meetBanner) {
          await drawImageRect(formData.meetBanner, px(0), py(215), px(1122), py(385), false, 'cover', false);
        }

        // 3. Feature Presentation: Two Speakers
        // Speaker 1 (Left Box b1: x:35..306, y:677..947)
        if (formData.speaker1Photo) {
          await drawImageRect(formData.speaker1Photo, px(39), py(681), px(263), py(262), false, 'cover', false, px(24));
        }
        if (formData.speaker1Name) {
          drawText(formData.speaker1Name, px(330), py(775), `bold ${fs(28)}px serif`, 'left', '#b71c1c', 'middle');
        }
        if (formData.speaker1Company) {
          let s1Comp = formData.speaker1Company.trim();
          if (!s1Comp.startsWith('(')) s1Comp = `(${s1Comp})`;
          drawText(s1Comp, px(330), py(820), `bold ${fs(19)}px sans-serif`, 'left', '#1a1a1a', 'middle');
        }

        // Speaker 2 (Right Box b2: x:563..833, y:677..947)
        if (formData.speaker2Photo) {
          await drawImageRect(formData.speaker2Photo, px(567), py(681), px(262), py(262), false, 'cover', false, px(24));
        }
        if (formData.speaker2Name) {
          drawText(formData.speaker2Name, px(860), py(775), `bold ${fs(28)}px serif`, 'left', '#b71c1c', 'middle');
        }
        if (formData.speaker2Company) {
          let s2Comp = formData.speaker2Company.trim();
          if (!s2Comp.startsWith('(')) s2Comp = `(${s2Comp})`;
          drawText(s2Comp, px(860), py(820), `bold ${fs(19)}px sans-serif`, 'left', '#1a1a1a', 'middle');
        }

        // 4. Meeting Info Bar (Dividers and icons are centered around Y = 1040)
        // Section 1: Date (x: 35..207, calendar icon at x: 45..80, y: 1022..1058)
        const dateMatch = formData.meetDateText.trim().match(/^(\d+)(st|nd|rd|th)?\s*(.*)$/i);
        if (dateMatch) {
          const num = dateMatch[1];
          let suff = dateMatch[2];
          if (!suff) {
            const d = parseInt(num, 10);
            if (d === 1 || d === 21 || d === 31) suff = 'st';
            else if (d === 2 || d === 22) suff = 'nd';
            else if (d === 3 || d === 23) suff = 'rd';
            else suff = 'th';
          }
          const month = dateMatch[3] || 'August';

          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillStyle = '#1a1a1a';
          ctx.font = `bold ${fs(22)}px sans-serif`;
          const numW = ctx.measureText(num).width;
          ctx.fillText(num, px(90), py(1036));

          ctx.font = `bold ${fs(12)}px sans-serif`;
          const suffW = ctx.measureText(suff).width;
          ctx.fillText(suff, px(90) + numW + px(1), py(1036) - fs(22) * 0.4);

          ctx.font = `bold ${fs(19)}px sans-serif`;
          ctx.fillText(month, px(90) + numW + suffW + px(4), py(1036));
        } else {
          drawText(formData.meetDateText, px(90), py(1028), `bold ${fs(20)}px sans-serif`, 'left', '#1a1a1a', 'middle');
        }
        drawText(formData.meetDayOfWeek, px(90), py(1058), `bold ${fs(19)}px sans-serif`, 'left', '#1a1a1a', 'middle');

        // Section 2: Time (x: 207..376, clock icon at x: 215..248, y: 1022..1056)
        const timeParts = formData.meetTimeText.split(/\s+TO\s+/i);
        const tStart = timeParts[0] || '07 : 30 AM';
        const tEnd = timeParts[1] || '10 : 00 AM';
        drawText(tStart, px(255), py(1024), `bold ${fs(16)}px sans-serif`, 'left', '#1a1a1a', 'middle');
        drawText('TO', px(280), py(1041), `bold ${fs(11)}px sans-serif`, 'left', '#666666', 'middle');
        drawText(tEnd, px(255), py(1058), `bold ${fs(16)}px sans-serif`, 'left', '#1a1a1a', 'middle');

        // Section 3: Venue (x: 376..674, pin icon at x: 390..425, y: 1021..1057)
        drawText(formData.venueName, px(435), py(1014), `bold ${fs(17)}px sans-serif`, 'left', '#b71c1c', 'middle');
        wrapText(formData.venueAddress, px(435), py(1026), px(230), py(14), 'left', '#1a1a1a', `bold ${fs(11.5)}px sans-serif`);

        // Section 4: Meeting Fees (x: 674..869, rupee icon at x: 690..725, y: 1027..1061)
        drawText('MEETING FEES', px(735), py(1028), `bold ${fs(15)}px sans-serif`, 'left', '#1a1a1a', 'middle');
        drawText(formData.meetingFees, px(735), py(1054), `bold ${fs(22)}px sans-serif`, 'left', '#1a1a1a', 'middle');

        // Section 5: QR Code & Brahmin Connect text (x: 869..1085, PAY HERE ---> at x: 870..986, y: 1031..1044)
        drawText('BRAHMIN CONNECT', px(875), py(1058), `bold ${fs(12)}px sans-serif`, 'left', '#0f2d59', 'middle');
        if (formData.paymentQr) {
          await drawImageRect(formData.paymentQr, px(992), py(1002), px(80), py(80), false, 'contain', false);
        }

        // 5. Visitor Sponsor Boxes (6 boxes at y = 1223..1308)
        const vBoxes = [
          { x: px(24), w: px(178) },
          { x: px(226), w: px(166) },
          { x: px(418), w: px(178) },
          { x: px(621), w: px(178) },
          { x: px(833), w: px(120) },
          { x: px(978), w: px(122) },
        ];
        for (let i = 0; i < vBoxes.length; i++) {
          const spLogo = formData.sponsorLogos[i];
          if (spLogo) {
            await drawImageRect(spLogo, vBoxes[i].x, py(1227), vBoxes[i].w, py(77), false, 'contain', false);
          }
        }

        // 6. Bottom Contact Number
        if (formData.contactNumber) {
          drawText(formData.contactNumber, px(105), py(1360), `bold ${fs(32)}px sans-serif`, 'left', '#1a1a1a', 'middle');
        }
      }

      // Template 5: Birthday Poster (Item 33)
      if (selectedTemplate === 'birthday') {
        canvas.width = 1080;
        canvas.height = 1350;
        const W = 1080;
        const H = 1350;

        // Draw royal celebratory gradient
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, '#581c87'); // deep royal purple
        grad.addColorStop(0.5, '#701a75'); // maroon/wine
        grad.addColorStop(1, '#1e1b4b'); // dark navy
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        // Golden decorative double borders
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 10;
        ctx.strokeRect(36, 36, W - 72, H - 72);
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.4)';
        ctx.lineWidth = 2;
        ctx.strokeRect(48, 48, W - 96, H - 96);

        // Header logo / title
        drawText('BRAHMIN BUSINESS CONNECT', W / 2, 110, 'bold 36px serif', 'center', '#F59E0B', 'middle');
        drawText('★ BBCN BIRTHDAY CELEBRATIONS ★', W / 2, 165, 'bold 22px sans-serif', 'center', '#FEF3C7', 'middle');

        // Circular Photo with golden border
        if (formData.personPhoto) {
          await drawImageRect(formData.personPhoto, W / 2 - 170, 230, 340, 340, true, 'cover', false);
        } else {
          // Placeholder circular frame
          ctx.beginPath();
          ctx.arc(W / 2, 400, 160, 0, Math.PI * 2);
          ctx.fillStyle = '#FEF3C7';
          ctx.fill();
          drawText('🎂', W / 2, 410, '72px sans-serif', 'center', '#D97706', 'middle');
        }

        // Happy Birthday Text
        drawText('HAPPY BIRTHDAY', W / 2, 650, '800 60px serif', 'center', '#FDE68A', 'middle');

        // Member Name
        drawText(formData.personName || 'Dear Member', W / 2, 740, 'bold 44px sans-serif', 'center', '#FFFFFF', 'middle');

        // Business Name & City
        if (formData.businessName) {
          drawText(formData.businessName, W / 2, 805, 'bold 30px sans-serif', 'center', '#FBBF24', 'middle');
        }
        if (formData.cityName) {
          drawText(`${formData.cityName} Chapter`, W / 2, 855, '24px sans-serif', 'center', '#E2E8F0', 'middle');
        }

        // Auspicious Blessing Box
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.fillRect(90, 920, W - 180, 180);
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2;
        ctx.strokeRect(90, 920, W - 180, 180);

        drawText('“ आयुष्मान् भव, दीर्घायुर्भव ”', W / 2, 975, 'italic bold 32px serif', 'center', '#FDE68A', 'middle');
        drawText('Wishing you good health, happiness, and abundant business growth!', W / 2, 1040, '22px sans-serif', 'center', '#FFFFFF', 'middle');

        // Footer date & brand
        drawText(`Celebrated on ${formData.dateText || new Date().toLocaleDateString('en-IN')}`, W / 2, 1200, '20px sans-serif', 'center', '#CBD5E1', 'middle');
      }

      // Output
      const dataUrl = canvas.toDataURL('image/png');
      setGeneratedImageUrl(dataUrl);

      // Save to history
      let templateTitle = 'KnowMyBusiness';
      if (selectedTemplate === 'presentation') templateTitle = 'PresentationSpeaker';
      if (selectedTemplate === 'sponsor') templateTitle = 'SupportSponsor';
      if (selectedTemplate === 'business_meet') templateTitle = 'BusinessMeet';
      if (selectedTemplate === 'birthday') templateTitle = 'BirthdayPoster';

      const safeName = (formData.businessName || formData.personName || 'Media').replace(/\s+/g, '_');
      const historyName = `${templateTitle}_${safeName}`;

      setHistory((prev) => [
        {
          id: Date.now().toString(),
          name: historyName,
          previewUrl: dataUrl,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    } catch (error) {
      console.error(error);
      alert('Error generating media');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = () => {
    if (generatedImageUrl) {
      let templateTitle = 'KnowMyBusiness';
      if (selectedTemplate === 'presentation') templateTitle = 'PresentationSpeaker';
      if (selectedTemplate === 'sponsor') templateTitle = 'SupportSponsor';
      if (selectedTemplate === 'business_meet') templateTitle = 'BusinessMeet';
      if (selectedTemplate === 'birthday') templateTitle = 'BirthdayPoster';

      const safeName = (formData.businessName || formData.personName || 'Media').replace(/\s+/g, '_');
      const filename = `${templateTitle}_${safeName}.png`;
      downloadWebImage(generatedImageUrl, filename);
    }
  };

  const userOptions = users.map((u) => ({
    key: u.uid,
    label: u.name || 'Unnamed',
  }));

  const tabs = [
    { key: 'template', label: 'Template' },
    { key: 'history', label: 'History' },
  ];

  const getTemplateTitle = () => {
    switch (selectedTemplate) {
      case 'presentation':
        return 'Presentation Speaker';
      case 'sponsor':
        return 'Support Sponsor';
      case 'business_meet':
        return 'Business Meet';
      default:
        return 'Know My Business';
    }
  };

  return (
    <AdminLayout title="Create Media" activeScreen="AdminCreateMedia">
      <AdminTabFilter tabs={tabs as any} activeKey={activeTab} onSelect={(k) => setActiveTab(k as any)} />

      {activeTab === 'template' && !selectedTemplate && (
        <View style={styles.templatesGrid}>
          {/* Template 1: Know My Business */}
          <TouchableOpacity style={styles.templateCard} onPress={() => setSelectedTemplate('know_my_business')}>
            <View style={styles.templateImageWrapper}>
              <RNImage
                source={require('../../../assets/template_know_my_business.png')}
                style={styles.templateImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.templateName}>Know My Business</Text>
          </TouchableOpacity>

          {/* Template 2: Presentation Speaker */}
          <TouchableOpacity style={styles.templateCard} onPress={() => setSelectedTemplate('presentation')}>
            <View style={styles.templateImageWrapper}>
              <RNImage
                source={require('../../../assets/template_presentation.png')}
                style={styles.templateImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.templateName}>Presentation Speaker</Text>
          </TouchableOpacity>

          {/* Template 3: Support Sponsor */}
          <TouchableOpacity style={styles.templateCard} onPress={() => setSelectedTemplate('sponsor')}>
            <View style={styles.templateImageWrapper}>
              <RNImage
                source={require('../../../assets/template_sponsor.png')}
                style={styles.templateImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.templateName}>Support Sponsor</Text>
          </TouchableOpacity>

          {/* Template 4: Business Meet */}
          <TouchableOpacity style={styles.templateCard} onPress={() => setSelectedTemplate('business_meet')}>
            <View style={styles.templateImageWrapper}>
              <RNImage
                source={require('../../../assets/template_business_meet.png')}
                style={styles.templateImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.templateName}>Business Meet</Text>
          </TouchableOpacity>

          {/* Template 5: Birthday Poster (Item 33) */}
          <TouchableOpacity style={styles.templateCard} onPress={() => setSelectedTemplate('birthday')}>
            <View style={[styles.templateImageWrapper, { backgroundColor: '#FEF3C7', justifyContent: 'center', alignItems: 'center' }]}>
              <Ionicons name="gift" size={54} color="#D97706" />
              <Text style={{ fontSize: 24, marginTop: 4 }}>🎂</Text>
            </View>
            <Text style={styles.templateName}>Birthday Poster</Text>
          </TouchableOpacity>
        </View>
      )}

      {activeTab === 'template' && selectedTemplate && (
        <ScrollView style={styles.formContainer} showsVerticalScrollIndicator={false}>
          <TouchableOpacity style={styles.backBtn} onPress={() => setSelectedTemplate(null)}>
            <Ionicons name="arrow-back" size={20} color={colors.primary} />
            <Text style={styles.backBtnText}>Back to templates</Text>
          </TouchableOpacity>

          <Text style={styles.sectionTitle}>{getTemplateTitle()}</Text>

          <AdminDropdownField
            label="Select Member"
            placeholder="Select a member..."
            searchable={true}
            searchPlaceholder="Search member name..."
            value={selectedUserId}
            options={userOptions}
            onSelect={handleUserSelect}
          />

          {selectedUserId ? (
            <View style={styles.formFields}>
              {/* Common Fields */}
              <AdminFormField
                label="City Name"
                value={formData.cityName}
                onChangeText={(t: string) => setFormData({ ...formData, cityName: t })}
              />

              {/* Template specific main fields */}
              {(selectedTemplate === 'know_my_business' || selectedTemplate === 'presentation') && (
                <>
                  <AdminFormField
                    label="Person Name"
                    value={formData.personName}
                    onChangeText={(t: string) => setFormData({ ...formData, personName: t })}
                  />
                  <AdminFormField
                    label="Business Name"
                    value={formData.businessName}
                    onChangeText={(t: string) => setFormData({ ...formData, businessName: t })}
                  />
                </>
              )}

              {/* Date Field for KMB & Presentation & Sponsor */}
              {selectedTemplate !== 'business_meet' && (
                <AdminFormField
                  label="Date (e.g. 04 June 2026)"
                  value={formData.dateText}
                  onChangeText={(t: string) => setFormData({ ...formData, dateText: t })}
                />
              )}

              {/* Know My Business specific fields */}
              {selectedTemplate === 'know_my_business' && (
                <>
                  <AdminFormField
                    label="Business Address"
                    value={formData.businessAddress}
                    onChangeText={(t: string) => setFormData({ ...formData, businessAddress: t })}
                    multiline
                  />
                  <AdminFormField
                    label="Visiting Hours"
                    value={formData.visitingHoursText}
                    onChangeText={(t: string) => setFormData({ ...formData, visitingHoursText: t })}
                  />
                </>
              )}

              {/* Presentation, Sponsor, and Business Meet Contact Number */}
              {selectedTemplate !== 'know_my_business' && (
                <AdminFormField
                  label="Contact Number"
                  value={formData.contactNumber}
                  onChangeText={(t: string) => setFormData({ ...formData, contactNumber: t })}
                />
              )}

              {/* Sponsor Specific Date/Time Details */}
              {selectedTemplate === 'sponsor' && (
                <>
                  <AdminFormField
                    label="Day of Week (e.g. Thursday)"
                    value={formData.dayOfWeekText}
                    onChangeText={(t: string) => setFormData({ ...formData, dayOfWeekText: t })}
                  />
                  <AdminFormField
                    label="Event Time (e.g. 06 : 00 PM to 09 : 30 PM)"
                    value={formData.eventTimeText}
                    onChangeText={(t: string) => setFormData({ ...formData, eventTimeText: t })}
                  />
                </>
              )}

              {/* Images Row for KMB, Presentation, Sponsor */}
              {selectedTemplate !== 'business_meet' && (
                <View style={styles.imagePickersRow}>
                  {/* Chapter Logo */}
                  <View style={styles.imagePickerWrap}>
                    <Text style={styles.imagePickerLabel}>Chapter Logo</Text>
                    <TouchableOpacity style={styles.imagePreview} onPress={() => handlePickImage('chapterLogo')}>
                      {formData.chapterLogo ? (
                        <RNImage source={{ uri: formData.chapterLogo }} style={styles.imagePreviewImg} />
                      ) : (
                        <Ionicons name="camera-outline" size={24} color={colors.textTertiary} />
                      )}
                    </TouchableOpacity>
                  </View>

                  {/* Company Logo / Business Logo */}
                  {(selectedTemplate === 'know_my_business' || selectedTemplate === 'sponsor') && (
                    <View style={styles.imagePickerWrap}>
                      <Text style={styles.imagePickerLabel}>
                        {selectedTemplate === 'sponsor' ? 'Company Logo' : 'Business Logo'}
                      </Text>
                      <TouchableOpacity style={styles.imagePreview} onPress={() => handlePickImage('businessLogo')}>
                        {formData.businessLogo ? (
                          <RNImage source={{ uri: formData.businessLogo }} style={styles.imagePreviewImg} />
                        ) : (
                          <Ionicons name="camera-outline" size={24} color={colors.textTertiary} />
                        )}
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Person Photo */}
                  {selectedTemplate !== 'sponsor' && (
                    <View style={styles.imagePickerWrap}>
                      <Text style={styles.imagePickerLabel}>Person Photo</Text>
                      <TouchableOpacity style={styles.imagePreview} onPress={() => handlePickImage('personPhoto')}>
                        {formData.personPhoto ? (
                          <RNImage source={{ uri: formData.personPhoto }} style={styles.imagePreviewImg} />
                        ) : (
                          <Ionicons name="camera-outline" size={24} color={colors.textTertiary} />
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}

              {/* Business Meet Specific Sections */}
              {selectedTemplate === 'business_meet' && (
                <>
                  {/* Header Images: Chapter Logo & Banner Image */}
                  <View style={styles.imagePickersRow}>
                    <View style={styles.imagePickerWrap}>
                      <Text style={styles.imagePickerLabel}>Chapter Logo</Text>
                      <TouchableOpacity style={styles.imagePreview} onPress={() => handlePickImage('chapterLogo')}>
                        {formData.chapterLogo ? (
                          <RNImage source={{ uri: formData.chapterLogo }} style={styles.imagePreviewImg} />
                        ) : (
                          <Ionicons name="camera-outline" size={24} color={colors.textTertiary} />
                        )}
                      </TouchableOpacity>
                    </View>

                    <View style={styles.imagePickerWrap}>
                      <Text style={styles.imagePickerLabel}>Banner Image (Event/Group Photo)</Text>
                      <TouchableOpacity style={[styles.imagePreview, { width: 180 }]} onPress={() => handlePickImage('meetBanner')}>
                        {formData.meetBanner ? (
                          <RNImage source={{ uri: formData.meetBanner }} style={styles.imagePreviewImg} />
                        ) : (
                          <Ionicons name="images-outline" size={24} color={colors.textTertiary} />
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Feature Presentation (Speakers) */}
                  <View style={styles.groupedSection}>
                    <Text style={styles.groupedSectionTitle}>Feature Presentation Speakers</Text>

                    {/* Speaker 1 */}
                    <Text style={{ ...typography.bodySmallMedium, color: colors.primary, marginTop: spacing.xs }}>Speaker 1 (Left Box)</Text>
                    <AdminFormField
                      label="Speaker 1 Name"
                      value={formData.speaker1Name}
                      onChangeText={(t: string) => setFormData({ ...formData, speaker1Name: t })}
                    />
                    <AdminFormField
                      label="Speaker 1 Company Name"
                      value={formData.speaker1Company}
                      onChangeText={(t: string) => setFormData({ ...formData, speaker1Company: t })}
                    />
                    <View style={styles.imagePickerWrap}>
                      <Text style={styles.imagePickerLabel}>Speaker 1 Photo</Text>
                      <TouchableOpacity style={styles.imagePreview} onPress={() => handlePickImage('speaker1Photo')}>
                        {formData.speaker1Photo ? (
                          <RNImage source={{ uri: formData.speaker1Photo }} style={styles.imagePreviewImg} />
                        ) : (
                          <Ionicons name="person-outline" size={24} color={colors.textTertiary} />
                        )}
                      </TouchableOpacity>
                    </View>

                    {/* Speaker 2 */}
                    <Text style={{ ...typography.bodySmallMedium, color: colors.primary, marginTop: spacing.md }}>Speaker 2 (Right Box)</Text>
                    <AdminFormField
                      label="Speaker 2 Name"
                      value={formData.speaker2Name}
                      onChangeText={(t: string) => setFormData({ ...formData, speaker2Name: t })}
                    />
                    <AdminFormField
                      label="Speaker 2 Company Name"
                      value={formData.speaker2Company}
                      onChangeText={(t: string) => setFormData({ ...formData, speaker2Company: t })}
                    />
                    <View style={styles.imagePickerWrap}>
                      <Text style={styles.imagePickerLabel}>Speaker 2 Photo</Text>
                      <TouchableOpacity style={styles.imagePreview} onPress={() => handlePickImage('speaker2Photo')}>
                        {formData.speaker2Photo ? (
                          <RNImage source={{ uri: formData.speaker2Photo }} style={styles.imagePreviewImg} />
                        ) : (
                          <Ionicons name="person-outline" size={24} color={colors.textTertiary} />
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>

                  <AdminFormField
                    label="Business Meet Number (e.g. 6 for 6th Business Meet)"
                    value={formData.meetNumber}
                    onChangeText={(t: string) => setFormData({ ...formData, meetNumber: t.replace(/\D/g, '').slice(0, 3) })}
                    keyboardType="numeric"
                  />

                  {/* Meeting Details Bar */}
                  <View style={styles.groupedSection}>
                    <Text style={styles.groupedSectionTitle}>Meeting Details (Info Bar)</Text>
                    <AdminFormField
                      label="Date (e.g. 13th August)"
                      value={formData.meetDateText}
                      onChangeText={(t: string) => setFormData({ ...formData, meetDateText: t })}
                    />
                    <AdminFormField
                      label="Day of Week (e.g. Thursday)"
                      value={formData.meetDayOfWeek}
                      onChangeText={(t: string) => setFormData({ ...formData, meetDayOfWeek: t })}
                    />
                    <AdminFormField
                      label="Time (e.g. 07 : 30 AM TO 10 : 00 AM)"
                      value={formData.meetTimeText}
                      onChangeText={(t: string) => setFormData({ ...formData, meetTimeText: t })}
                    />
                    <AdminFormField
                      label="Venue Name"
                      value={formData.venueName}
                      onChangeText={(t: string) => setFormData({ ...formData, venueName: t })}
                    />
                    <AdminFormField
                      label="Venue Address"
                      value={formData.venueAddress}
                      onChangeText={(t: string) => setFormData({ ...formData, venueAddress: t })}
                      multiline
                    />
                    <AdminFormField
                      label="Meeting Fees"
                      value={formData.meetingFees}
                      onChangeText={(t: string) => setFormData({ ...formData, meetingFees: t })}
                    />

                    {/* Payment QR Code */}
                    <View style={styles.imagePickerWrap}>
                      <Text style={styles.imagePickerLabel}>Payment QR Code</Text>
                      <TouchableOpacity style={styles.imagePreview} onPress={() => handlePickImage('paymentQr')}>
                        {formData.paymentQr ? (
                          <RNImage source={{ uri: formData.paymentQr }} style={styles.imagePreviewImg} />
                        ) : (
                          <Ionicons name="qr-code-outline" size={24} color={colors.textTertiary} />
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Visitor Sponsors */}
                  <View style={styles.groupedSection}>
                    <Text style={styles.groupedSectionTitle}>Visitors Sponsor Logos (Bottom 6 Boxes)</Text>
                    <View style={styles.imagePickersRow}>
                      {[
                        'Title Sponsor',
                        'Co-Sponsor 1',
                        'Co-Sponsor 2',
                        'Support Sponsor',
                        'City Sponsor 1',
                        'City Sponsor 2',
                      ].map((title, idx) => (
                        <View key={`sp-${idx}`} style={styles.imagePickerWrap}>
                          <Text style={styles.imagePickerLabel}>{title}</Text>
                          <TouchableOpacity
                            style={styles.imagePreview}
                            onPress={() => handlePickImage(`sponsorLogo_${idx}`)}
                          >
                            {formData.sponsorLogos[idx] ? (
                              <RNImage source={{ uri: formData.sponsorLogos[idx]! }} style={styles.imagePreviewImg} />
                            ) : (
                              <Ionicons name="image-outline" size={24} color={colors.textTertiary} />
                            )}
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  </View>
                </>
              )}

              {/* Presentation Speaker Specific Sections */}
              {selectedTemplate === 'presentation' && (
                <>
                  {/* SERVICES (5 Points) */}
                  <View style={styles.groupedSection}>
                    <Text style={styles.groupedSectionTitle}>Services (5 Bullet Points)</Text>
                    {formData.services.map((service, idx) => (
                      <AdminFormField
                        key={`service-${idx}`}
                        label={`Service ${idx + 1}`}
                        value={service}
                        onChangeText={(t: string) => handleServiceChange(t, idx)}
                      />
                    ))}
                  </View>

                  {/* SPECIFIC ASK (Up to 8 Points) */}
                  <View style={styles.groupedSection}>
                    <Text style={styles.groupedSectionTitle}>Specific Ask (Up to 8 Points)</Text>
                    {formData.specificAsks.map((ask, idx) => (
                      <AdminFormField
                        key={`ask-${idx}`}
                        label={`Ask ${idx + 1}`}
                        value={ask}
                        onChangeText={(t: string) => handleSpecificAskChange(t, idx)}
                      />
                    ))}
                  </View>

                  {/* CHIEF GUESTS (Max 4) */}
                  <View style={styles.groupedSection}>
                    <Text style={styles.groupedSectionTitle}>Chief Guests (Bottom Banner - Max 4)</Text>
                    {formData.chiefGuests.map((guest, idx) => (
                      <View key={`guest-${idx}`} style={styles.guestRow}>
                        <View style={{ flex: 1 }}>
                          <AdminFormField
                            label={`Guest ${idx + 1} Name`}
                            value={guest.name}
                            onChangeText={(t: string) => handleChiefGuestChange('name', t, idx)}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <AdminFormField
                            label={`Designation`}
                            value={guest.designation}
                            onChangeText={(t: string) => handleChiefGuestChange('designation', t, idx)}
                          />
                        </View>
                      </View>
                    ))}
                  </View>
                </>
              )}

              <Button
                title={isGenerating ? 'Generating...' : 'Generate Image'}
                onPress={handleGenerate}
                disabled={isGenerating}
                style={{ marginTop: spacing.md, marginBottom: spacing.xl }}
              />
            </View>
          ) : null}
        </ScrollView>
      )}

      {activeTab === 'history' && (
        <View style={styles.historyGrid}>
          {history.length === 0 ? (
            <Text style={{ ...typography.body, color: colors.textSecondary }}>No media generated yet.</Text>
          ) : (
            history.map((item) => (
              <View key={item.id} style={styles.historyCard}>
                <RNImage source={{ uri: item.previewUrl }} style={styles.historyImg} resizeMode="contain" />
                <Text style={styles.historyName}>{item.name}</Text>
                <Button
                  title="Download"
                  onPress={() => downloadWebImage(item.previewUrl, item.name + '.png')}
                  variant="outline"
                />
              </View>
            ))
          )}
        </View>
      )}

      <Modal visible={!!generatedImageUrl} transparent={false} animationType="slide">
        <View style={styles.fullScreenModal}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setGeneratedImageUrl(null)} style={styles.modalCloseBtn}>
              <Ionicons name="close" size={28} color="#fff" />
            </TouchableOpacity>
            <Button title="Download Image" onPress={handleDownload} />
          </View>
          <View style={styles.modalContent}>
            {generatedImageUrl && (
              <RNImage
                source={{ uri: generatedImageUrl }}
                style={styles.fullScreenImage}
                resizeMode="contain"
              />
            )}
          </View>
        </View>
      </Modal>
    </AdminLayout>
  );
};

export default AdminCreateMediaScreen;

const styles = StyleSheet.create({
  templatesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
  },
  templateCard: {
    width: 200,
    alignItems: 'center',
    gap: spacing.sm,
  },
  templateImageWrapper: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.sm,
  },
  templateImage: {
    width: '100%',
    height: '100%',
  },
  templateName: {
    ...typography.bodyMedium,
    textAlign: 'center',
  },
  formContainer: {
    maxWidth: 700,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  backBtnText: {
    ...typography.bodyMedium,
    color: colors.primary,
  },
  sectionTitle: {
    ...typography.h3,
    marginBottom: spacing.md,
  },
  formFields: {
    marginTop: spacing.md,
    gap: spacing.md,
  },
  imagePickersRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
    marginVertical: spacing.sm,
  },
  imagePickerWrap: {
    gap: spacing.xs,
  },
  imagePickerLabel: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  imagePreview: {
    width: 100,
    height: 100,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  imagePreviewImg: {
    width: '100%',
    height: '100%',
  },
  groupedSection: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  groupedSectionTitle: {
    ...typography.bodyMedium,
    fontWeight: '600',
    color: colors.primary,
    marginBottom: spacing.xs,
  },
  guestRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  historyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
  },
  historyCard: {
    width: 250,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  historyImg: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.background,
  },
  historyName: {
    ...typography.bodySmallMedium,
    textAlign: 'center',
  },
  fullScreenModal: {
    flex: 1,
    backgroundColor: '#000',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.lg,
    paddingTop: spacing.xl,
    backgroundColor: 'rgba(0,0,0,0.5)',
    zIndex: 10,
  },
  modalCloseBtn: {
    padding: spacing.sm,
  },
  modalContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullScreenImage: {
    width: '90%',
    height: '90%',
  },
});
