import { RepositorySyncStatus } from './RepositorySyncStatus';
import { useApp } from '../context/AppContext';

export function MiniAppSyncBar() {
  const { shop, cloudSync, repositoryMode } = useApp();
  if (repositoryMode) return <RepositorySyncStatus />;
  if (!cloudSync) return null;
  const km = shop.language === 'km';
  const { status, owner } = cloudSync;
  const messages = km ? {
    saved: 'បានរក្សាទុក', saving: 'កំពុងរក្សាទុក…', offline: 'មិនទាន់បានរក្សាទុក។ សូមទុកកម្មវិធីបើក និងពិនិត្យអ៊ីនធឺណិត។',
    conflict: 'មានទិន្នន័យថ្មីពីឧបករណ៍ផ្សេង។ សូមរក្សាច្បាប់ចម្លង មុនពេលបើកទិន្នន័យចុងក្រោយ។',
    expired: 'សូមបើក កម្រៃ ឡើងវិញពី Telegram។ ការកែប្រែមិនទាន់ផ្ញើត្រូវបានរក្សាក្នុងឧបករណ៍នេះ។',
  } : {
    saved: 'Saved', saving: 'Saving…', offline: 'Not synced yet. Keep Kamrai open and check your internet connection.',
    conflict: 'This shop changed on another device. Download your unsynced copy before loading the latest data.',
    expired: 'Reopen Kamrai from Telegram. Unsynced changes are kept on this device.',
  };
  const blocked = status === 'conflict' || status === 'expired';
  return <div className={`shrink-0 border-b px-4 py-2 text-[11px] ${['saved','saving'].includes(status)
    ? 'bg-[#F0FDF4] border-[#DCFCE7] text-[#14532D]' : 'bg-[#FEF3C7] border-[#FDE68A] text-[#92400E]'}`}>
    <div className="flex justify-between gap-3" role="status">
      <span className="truncate">{owner.username ? `@${owner.username}` : owner.firstName} · {km ? 'សាកល្បង' : 'Pilot'}</span>
      <span className="text-right">{messages[status]}</span>
    </div>
    {blocked && <div className="space-y-2 pt-2">
      <button type="button" className="pressable min-h-[44px] mr-4 font-bold underline" onClick={cloudSync.downloadLocal}>
        {km ? 'ទាញយកការកែប្រែមិនទាន់រក្សាទុក' : 'Download unsynced copy'}
      </button>
      <button type="button" className="pressable min-h-[44px] font-bold underline"
        onClick={status === 'conflict' ? cloudSync.loadCloud : () => window.location.reload()}>
        {km ? 'បើកទិន្នន័យចុងក្រោយ' : 'Load latest saved data'}
      </button>
    </div>}
  </div>;
}
