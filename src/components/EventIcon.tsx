import React from 'react';
import {
  Activity,
  Apple,
  Bell,
  ClipboardCheck,
  Coffee,
  Droplets,
  Dumbbell,
  Eye,
  Heart,
  Moon,
  Pill,
  Sun,
} from 'lucide-react';
import { EventIconId } from '../../shared/types';

interface EventIconProps {
  icon: EventIconId;
  className?: string;
}

export const EventIcon: React.FC<EventIconProps> = ({ icon, className = 'w-4 h-4' }) => {
  switch (icon) {
    case 'droplets':
      return <Droplets className={className} />;
    case 'coffee':
      return <Coffee className={className} />;
    case 'eye':
      return <Eye className={className} />;
    case 'stretch':
      return <Activity className={className} />;
    case 'pill':
      return <Pill className={className} />;
    case 'apple':
      return <Apple className={className} />;
    case 'dumbbell':
      return <Dumbbell className={className} />;
    case 'clipboard':
      return <ClipboardCheck className={className} />;
    case 'heart':
      return <Heart className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'moon':
      return <Moon className={className} />;
    case 'bell':
    default:
      return <Bell className={className} />;
  }
};
