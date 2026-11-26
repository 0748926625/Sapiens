import React from 'react';
import { AnimalKey } from '../types/curriculum';

interface AnimalIllustrationProps {
  animal: AnimalKey;
  className?: string;
}

export const AnimalIllustration: React.FC<AnimalIllustrationProps> = ({
  animal,
  className = 'w-8 h-8',
}) => {
  switch (animal) {
    case 'renard':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M8 10L15 16L25 16L32 10L34 23L20 34L6 23L8 10Z" fill="#EA580C" />
          <path d="M8 10L13 15L9 19L8 10Z" fill="#9A3412" />
          <path d="M32 10L27 15L31 19L32 10Z" fill="#9A3412" />
          <path d="M6 23L15 24L20 34L6 23Z" fill="#FFF7ED" />
          <path d="M34 23L25 24L20 34L34 23Z" fill="#FFF7ED" />
          <circle cx="15" cy="21" r="1.8" fill="#0F172A" />
          <circle cx="25" cy="21" r="1.8" fill="#0F172A" />
          <circle cx="20" cy="31" r="2.2" fill="#0F172A" />
        </svg>
      );
    case 'hibou':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="8" y="9" width="24" height="25" rx="11" fill="#78350F" />
          <path d="M9 12L14 14L11 8L9 12Z" fill="#451A03" />
          <path d="M31 12L26 14L29 8L31 12Z" fill="#451A03" />
          <circle cx="15" cy="19" r="5" fill="#FEF3C7" />
          <circle cx="25" cy="19" r="5" fill="#FEF3C7" />
          <circle cx="15" cy="19" r="2.2" fill="#0F172A" />
          <circle cx="25" cy="19" r="2.2" fill="#0F172A" />
          <path d="M18 23L22 23L20 27L18 23Z" fill="#D97706" />
          <path d="M14 29C16 27.5 24 27.5 26 29" stroke="#FDE68A" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'panda':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <circle cx="11" cy="12" r="5" fill="#1E293B" />
          <circle cx="29" cy="12" r="5" fill="#1E293B" />
          <circle cx="20" cy="22" r="12" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.5" />
          <ellipse cx="15" cy="20" rx="3.2" ry="4" transform="rotate(-15 15 20)" fill="#1E293B" />
          <ellipse cx="25" cy="20" rx="3.2" ry="4" transform="rotate(15 25 20)" fill="#1E293B" />
          <circle cx="15.3" cy="19.5" r="1.2" fill="#FFFFFF" />
          <circle cx="24.7" cy="19.5" r="1.2" fill="#FFFFFF" />
          <ellipse cx="20" cy="25" rx="2.2" ry="1.5" fill="#1E293B" />
        </svg>
      );
    case 'tortue':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <circle cx="31" cy="21" r="4.5" fill="#4ADE80" />
          <circle cx="32.5" cy="20" r="1" fill="#0F172A" />
          <path d="M7 25C7 16.5 12.5 12 19 12C25.5 12 29 16.5 29 25H7Z" fill="#15803D" />
          <path d="M13 18L19 15L24 18L22 23H15L13 18Z" fill="#22C55E" />
          <rect x="9" y="25" width="4" height="5" rx="2" fill="#4ADE80" />
          <rect x="22" y="25" width="4" height="5" rx="2" fill="#4ADE80" />
        </svg>
      );
    case 'chat':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M9 17L10 8L17 13H23L30 8L31 17C32 25 27 32 20 32C13 32 8 25 9 17Z" fill="#64748B" />
          <path d="M11.5 15L12 10.5L15.5 13.5H11.5Z" fill="#FCA5A5" />
          <path d="M28.5 15L28 10.5L24.5 13.5H28.5Z" fill="#FCA5A5" />
          <circle cx="15.5" cy="20.5" r="1.8" fill="#FEF08A" />
          <circle cx="24.5" cy="20.5" r="1.8" fill="#FEF08A" />
          <circle cx="15.5" cy="20.5" r="0.9" fill="#0F172A" />
          <circle cx="24.5" cy="20.5" r="0.9" fill="#0F172A" />
          <path d="M18.5 24L21.5 24L20 26L18.5 24Z" fill="#FDA4AF" />
        </svg>
      );
    case 'grenouille':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <circle cx="13" cy="14" r="5" fill="#16A34A" />
          <circle cx="27" cy="14" r="5" fill="#16A34A" />
          <ellipse cx="20" cy="23" rx="13" ry="9" fill="#22C55E" />
          <circle cx="13" cy="14" r="2.5" fill="#FFFFFF" />
          <circle cx="27" cy="14" r="2.5" fill="#FFFFFF" />
          <circle cx="13" cy="14" r="1.2" fill="#0F172A" />
          <circle cx="27" cy="14" r="1.2" fill="#0F172A" />
          <path d="M14 25C16.5 27.5 23.5 27.5 26 25" stroke="#14532D" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'abeille':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <ellipse cx="15" cy="14" rx="5" ry="7" transform="rotate(-25 15 14)" fill="#E0F2FE" stroke="#7DD3FC" strokeWidth="1.2" />
          <ellipse cx="25" cy="14" rx="5" ry="7" transform="rotate(25 25 14)" fill="#E0F2FE" stroke="#7DD3FC" strokeWidth="1.2" />
          <ellipse cx="20" cy="24" rx="10" ry="7.5" fill="#FACC15" />
          <rect x="15" y="17" width="3" height="14" rx="1" fill="#1E293B" />
          <rect x="21" y="17" width="3" height="14" rx="1" fill="#1E293B" />
          <circle cx="12.5" cy="22.5" r="1.3" fill="#0F172A" />
        </svg>
      );
  }
};
