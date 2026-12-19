"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const choices = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];
const subscribe = () => () => {};

function useThemeChoice() {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return { mounted, ...useTheme() };
}

/** The Light, Dark and System items, for any dropdown menu. */
export function ThemeChoices() {
  const { mounted, theme, setTheme } = useThemeChoice();
  return (
    <DropdownMenuRadioGroup
      value={mounted ? theme : "system"}
      onValueChange={setTheme}
      aria-label="Color theme"
    >
      {choices.map(({ value, label, Icon }) => (
        <DropdownMenuRadioItem key={value} value={value} className="min-h-11">
          <Icon aria-hidden size={16} />
          {label}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}

export function ThemeSelector({ showLabel = false }: { showLabel?: boolean }) {
  const { mounted, theme } = useThemeChoice();
  const Icon = choices.find(({ value }) => mounted && value === theme)?.Icon ?? Monitor;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size={showLabel ? "default" : "icon"}
          aria-label="Appearance"
          className="appearance"
        >
          <Icon aria-hidden size={18} />
          {showLabel && "Appearance"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <ThemeChoices />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Light, Dark and System side by side, for Settings. */
export function ThemeOptions() {
  const { mounted, theme, setTheme } = useThemeChoice();
  return (
    <fieldset className="theme-options">
      <legend className="sr-only">Appearance</legend>
      {choices.map(({ value, label, Icon }) => (
        <label key={value}>
          <input
            type="radio"
            name="theme"
            value={value}
            checked={mounted && theme === value}
            onChange={() => setTheme(value)}
          />
          <Icon aria-hidden size={18} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
