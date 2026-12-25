import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/Select";
import type { GameTemplate } from "@/lib/account-data";

export default function GameTemplateSelect({ templates, onSelect, disabled }: {
  templates: GameTemplate[];
  disabled?: boolean;
  onSelect: (template: GameTemplate) => void;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor="create-template" className="block text-sm font-medium text-gray-700">
        Use a saved template <span className="font-normal text-gray-600">(optional)</span>
      </label>
      <Select disabled={disabled} onValueChange={(id) => {
        const template = templates.find((item) => item.id === id);
        if (template) onSelect(template);
      }}>
        <SelectTrigger id="create-template" className="mt-2 h-auto! min-h-11 py-2 [&>span]:min-w-0 [&>span]:[overflow-wrap:anywhere]">
          <SelectValue placeholder="Choose a template" />
        </SelectTrigger>
        <SelectContent position="item-aligned" className="w-[min(26rem,calc(100vw-32px))] max-h-[calc(100dvh-24px)]! max-w-[calc(100vw-32px)]!">
          {templates.map((template) => (
            <SelectItem key={template.id} value={template.id}><bdi>{template.name}</bdi></SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
