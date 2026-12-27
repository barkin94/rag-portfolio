import MessageComponent from "@/app/ama/_components/Chat/MessageHistory/Message";
import { LeftArrowIcon } from "@/common/components/Icons";
import * as mongodb from "@/backend/shared/mongodb";
import Link from "next/link";

export default async function ThreadPage(props: { params: Promise<{ threadId: string }> }) {
  const { threadId } = await props.params;

  const messages = (await mongodb.getMessages(threadId)) ?? [];

  return (
    <div>
      <div className="mb-4">
        <Link
          href="/admin/threads"
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          aria-label="Back to threads"
        >
          <LeftArrowIcon className="w-4 h-4" />
          <span>Back to threads</span>
        </Link>
      </div>
      <div className="space-y-3">
        {messages.map((msg, i) => (
          <MessageComponent key={i} role={msg.role} content={msg.content} />
        ))}
      </div>
    </div>
  );
};
