import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { visibleNav, visibleCreatePages } from '@/lib/navigation';
import { useAuth } from '@/lib/auth';
import { useRunEntryEnabled } from '@/hooks/useRecordingMode';

export function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const { can } = useAuth();
  const runEntry = useRunEntryEnabled();
  const nav = visibleNav(can, { runEntry });
  const creates = visibleCreatePages(can);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable;
      if ((e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  const go = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Go to a page or create something…" />
      <CommandList className="max-h-[420px]">
        <CommandEmpty>No page matches that.</CommandEmpty>
        {creates.length > 0 && <CommandGroup heading="Create">
          {creates.map((p) => (
            <CommandItem key={p.path} value={`${p.title} ${p.keywords ?? ''}`} onSelect={() => go(p.path)}>
              <p.icon className="mr-2 text-muted-foreground" />
              <span>{p.title}</span>
              <span className="ml-auto hidden text-xs text-muted-foreground sm:inline">{p.description}</span>
            </CommandItem>
          ))}
        </CommandGroup>}
        {nav.map((g) => (
          <CommandGroup key={g.title} heading={g.title}>
            {g.items.map((p) => (
              <CommandItem key={p.path} value={`${p.title} ${g.title} ${p.keywords ?? ''}`} onSelect={() => go(p.path)}>
                <p.icon className="mr-2 text-muted-foreground" />
                <span>{p.title}</span>
                <span className="ml-auto hidden max-w-[50%] truncate text-xs text-muted-foreground sm:inline">{p.description}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
