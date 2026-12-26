import {
  Activity, ALargeSmall, Anchor, BookOpen, Briefcase, Calendar, Camera, Car, Code, Coffee, Dumbbell, Earth, Film, Gamepad2, Gift, Globe,
  GraduationCap, Headphones, Heart, House, Laptop, Lightbulb, Link, ListTodo, MessageCircle, Mic, MonitorUp, Music, Newspaper, Palette, Pen,
  Pizza, Plane, QrCode, Quote, Rocket, ShoppingBag, Smartphone, SquarePlay, Star, Tablet, Target, Trophy, Users, Wallet, Wrench, Zap,
  type LucideIcon,
} from 'lucide-react'

/** The icons a card can have, by the name stored with it. */
export const IDEA_ICONS: Record<string, LucideIcon> = {
  Lightbulb, Rocket, Target, ListTodo, Star, Heart, Zap, Trophy, Briefcase, Users, Wallet, Calendar, Pen, Palette, ALargeSmall, Quote,
  BookOpen, GraduationCap, Newspaper, Link, Code, Laptop, MonitorUp, Smartphone, Tablet, QrCode, Wrench, Activity, Globe, Earth, Anchor, Plane,
  Car, House, Camera, SquarePlay, Film, Music, Mic, Headphones, MessageCircle, Gamepad2, Dumbbell, ShoppingBag, Gift, Coffee, Pizza,
}

/** Icons the old app offered that the library no longer has. */
const RENAMED: Record<string, string> = {
  Instagram: 'Camera', Youtube: 'SquarePlay', Book: 'BookOpen', Gamepad: 'Gamepad2', Phone: 'Smartphone', Tv: 'MonitorUp', TreesIcon: 'Globe',
}

export const iconName = (stored: string): string => {
  const name = RENAMED[stored] ?? stored
  return Object.hasOwn(IDEA_ICONS, name) ? name : 'Lightbulb'
}

export function IdeaIcon({ name, className }: { name: string; className?: string }) {
  const Icon = IDEA_ICONS[iconName(name)]
  return <Icon className={className} />
}
