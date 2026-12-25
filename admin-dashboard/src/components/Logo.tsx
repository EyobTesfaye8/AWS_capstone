export function LinkedFarmLogo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white shadow-sm ring-1 ring-brand-800/20">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M12 20V11"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M12 12C12 7.58172 15.5817 4 20 4C20 8.41828 16.4183 12 12 12Z"
            fill="currentColor"
            fillOpacity="0.92"
          />
          <path
            d="M12 14C12 10.6863 9.31371 8 6 8C6 11.3137 8.68629 14 12 14Z"
            fill="#8acaa9"
          />
          <circle cx="12" cy="20" r="1.5" fill="#8acaa9" />
          <path
            d="M7 20H17"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeOpacity="0.6"
          />
        </svg>
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="truncate text-sm font-bold tracking-tight text-slate-900">
            Linked Farm
          </div>
          <div className="truncate text-[11px] font-medium text-brand-700">
            RAG Knowledge Admin
          </div>
        </div>
      )}
    </div>
  );
}
