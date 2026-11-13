import { useState, type ElementType } from 'react';
import { useNavigate } from 'react-router-dom';
import { MoreHorizontal, Pencil, Trash2, Loader2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

/** "⋯" menu with Edit and Delete (with confirmation). Delete calls DELETE `deleteUrl`. */
export function RowActions({ editTo, deleteUrl, name, onDeleted, extra }: {
  editTo?: string;
  deleteUrl?: string;
  name: string;
  onDeleted?: () => void;
  extra?: { label: string; onSelect: () => void; icon?: ElementType }[];
}) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!deleteUrl) return;
    setBusy(true);
    try {
      const { data } = await api.delete(deleteUrl);
      toast({ title: data.message ?? 'Deleted', description: name });
      setConfirm(false);
      onDeleted?.();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not deleted', description: errorMessage(e) });
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${name}`}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {editTo && (
            <DropdownMenuItem onSelect={() => navigate(editTo)}>
              <Pencil className="mr-2 h-4 w-4" /> Edit
            </DropdownMenuItem>
          )}
          {extra?.map((x) => (
            <DropdownMenuItem key={x.label} onSelect={x.onSelect}>
              {x.icon && <x.icon className="mr-2 h-4 w-4" />} {x.label}
            </DropdownMenuItem>
          ))}
          {deleteUrl && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setConfirm(true)}>
                <Trash2 className="mr-2 h-4 w-4" /> Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This can't be undone. Records that are already used by orders, production or stock intake can't be deleted — you'll be told if that's the case.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                remove();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={busy}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
