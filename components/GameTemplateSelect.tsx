import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/Select";
import type { GameTemplate } from "@/lib/account-data";

export default function GameTemplateSelect({ templates, onSelect }: {
  templates: GameTemplate[];
  onSelect: (template: GameTemplate) => void;
}) {
  return (
    <label htmlFor="create-template" className="block text-sm font-medium text-gray-700">
      Start from a recurring game <span className="font-normal text-gray-400">(optional)</span>
      <Select onValueChange={(id) => {
        const template = templates.find((item) => item.id === id);
        if (template) onSelect(template);
      }}>
        <SelectTrigger id="create-template" className="mt-2">
          <SelectValue placeholder="Choose a template" />
        </SelectTrigger>
        <SelectContent>
          {templates.map((template) => <SelectItem key={template.id} value={template.id}>{template.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </label>
  );
}
