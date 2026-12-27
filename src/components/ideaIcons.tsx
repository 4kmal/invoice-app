import type { ComponentType } from 'react'
import {
  Activity, ALargeSmall, Anchor, Book, BookOpen, Briefcase, Calendar, Camera, Car, Cat, CircleQuestionMark, Cloud, Code, Coffee, Dog, Dumbbell,
  Earth, Film, Gamepad, Gift, Globe, GraduationCap, Headphones, Heart, House, Laptop, Lightbulb, Link, ListTodo, MessageCircle, Mic, MonitorUp,
  Moon, Music, Newspaper, Palette, Pen, Phone, Pizza, Plane, QrCode, Quote, Rocket, ShoppingBag, Smartphone, Star, Sun, Tablet, Target, TramFront,
  Trees, Trophy, Tv, Users, Wallet, Wrench, Zap,
} from 'lucide-react'

type Icon = ComponentType<{ className?: string }>

/** Two logos the icon library dropped, as it used to draw them (lucide, ISC licence). */
const logo = (paths: string[]): Icon =>
  function Logo({ className }) {
    return (
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
        {paths.map((d) => <path key={d} d={d} />)}
      </svg>
    )
  }
const Instagram = logo(['M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z', 'M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z', 'M17.5 6.5h.01'])
const Youtube = logo([
  'M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17',
  'm10 15 5-3-5-3z',
])

/** The icons a card can have, by the name stored with it. The old app's come first, in its order. */
export const IDEA_ICONS: Record<string, Icon> = {
  Instagram, Youtube, Lightbulb, Briefcase, Coffee, Music, Camera, Book, Palette, Code, Pen, Mic, Globe, Rocket, Star, Heart, Zap, Anchor, Gamepad,
  Headphones, Film, ShoppingBag, Plane, Gift, Sun, Moon, Cloud, Laptop, Phone, Tv, Pizza, Car, TramFront, Trees, Dog, Cat,
  Activity, ALargeSmall, BookOpen, Calendar, Dumbbell, Earth, GraduationCap, House, Link, ListTodo, MessageCircle, MonitorUp, Newspaper, QrCode,
  Quote, Smartphone, Tablet, Target, Trophy, Users, Wallet, Wrench,
}

/** Names it was stored under before. */
const RENAMED: Record<string, string> = { SquarePlay: 'Youtube', Gamepad2: 'Gamepad', TreesIcon: 'Trees' }

/** "" when there's no such icon. */
export const iconName = (stored: string): string => {
  const name = RENAMED[stored] ?? stored
  return Object.hasOwn(IDEA_ICONS, name) ? name : ''
}

export function IdeaIcon({ name, className }: { name: string; className?: string }) {
  const Icon = IDEA_ICONS[iconName(name)] ?? CircleQuestionMark
  return <Icon className={className} />
}
