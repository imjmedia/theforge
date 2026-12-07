import { FolderArchive } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui";
import { WorkshopHeaderIconButton } from "@/components/WorkshopButtons";

interface ExportSddButtonProps {
  onClick: () => void;
  disabled?: boolean;
  /** Motor de spec del proyecto. En V2 abre el wizard «Llevar al repo» (perfil ejecutable + ediciones). */
  specEngineVersion?: string | null;
}

/** Export spec-kit layout (V1) or open "Llevar al repo" wizard (V2) to start development. */
export function WorkshopExportSddButton({
  onClick,
  disabled,
  specEngineVersion,
}: ExportSddButtonProps) {
  const isV2 = specEngineVersion === "V2";
  const tooltip = isV2 ? "Llevar al repo (iniciar desarrollo)" : "Exportar SDD local (spec-kit)";
  const ariaLabel = isV2
    ? "Llevar al repo para iniciar desarrollo"
    : "Exportar bundle SDD compatible con spec-kit";

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <WorkshopHeaderIconButton onClick={onClick} disabled={disabled} aria-label={ariaLabel}>
          <FolderArchive className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
        </WorkshopHeaderIconButton>
      </TooltipTrigger>
      <TooltipContent side="bottom">{tooltip}</TooltipContent>
    </Tooltip>
  );
}
