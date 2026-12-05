import { ReactNode } from "react";

type Props = {
  icon: ReactNode;
  title: string;
  description: string;
};

export default function SupportCard({ icon, title, description }: Props) {
  return (
    <div className="flex w-full min-w-0 items-center gap-4 rounded-2xl bg-white p-4 shadow-sm sm:p-6">
      <div className="shrink-0 text-4xl text-orange-500">{icon}</div>

      <div className="min-w-0">
        <h3 className="text-lg font-semibold text-gray-900 sm:text-xl">{title}</h3>
        {/* Long emails can't wrap at spaces; let them break anywhere instead of overflowing. */}
        <p className="text-gray-600 [overflow-wrap:anywhere]">{description}</p>
      </div>
    </div>
  );
}
