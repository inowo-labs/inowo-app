import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Nav from "../../components/Nav";
import BackButton from "../../components/BackButton";
import EventCard from "../../components/EventCard";
import { api } from "../../lib/api";
import { isStellarAddress } from "../../lib/contract";
import { formatUsdc, shortAddress } from "../../lib/format";
import type { InowoEvent } from "../../lib/types";

interface Props {
  params: Promise<{ address: string }>;
}

const STATUS_ORDER = { Active: 0, Ended: 1, Cancelled: 2 } as const;

function byRelevance(a: InowoEvent, b: InowoEvent) {
  return (
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.date_unix - a.date_unix
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const address = (await params).address;
  return { title: `${shortAddress(address)} | Inowo` };
}

export default async function OrganizerPage({ params }: Props) {
  await connection();
  const address = (await params).address;
  if (!isStellarAddress(address)) notFound();

  const [stats, organizerEvents] = await Promise.all([
    api.organizerStats(address),
    api.organizerEvents(address),
  ]);

  const events = (
    await Promise.all(organizerEvents.data.map((id) => api.event(id)))
  ).sort(byRelevance);

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <Nav />

      <div className="max-w-5xl mx-auto px-6 py-16">
        <BackButton label="Back" />

        <header className="mb-10">
          <p className="text-sm text-slate-500 mb-1">Organizer</p>
          <h1 className="text-2xl sm:text-3xl font-bold font-mono break-all">{address}</h1>
        </header>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-12">
          <Stat label="Events created" value={String(stats.events_created)} />
          <Stat label="Events ended" value={String(stats.events_ended)} />
          <Stat label="Events cancelled" value={String(stats.events_cancelled)} />
          <Stat label="Total raised" value={formatUsdc(stats.total_raised)} />
          <Stat label="Total released" value={formatUsdc(stats.total_released)} />
          <Stat label="Total refunded" value={formatUsdc(stats.total_refunded)} />
        </div>

        <h2 className="text-xl font-semibold mb-4">Events organized</h2>
        {events.length === 0 ? (
          <div className="border border-dashed border-white/10 rounded-xl p-12 text-center">
            <p className="text-slate-300 font-medium mb-2">Nothing organized yet</p>
            <p className="text-slate-500 text-sm">
              This address has never created an event.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {events.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-slate-900 border border-white/10 rounded-xl p-4">
      <p className="text-xs text-slate-500 mb-1">{label}</p>
      <p className="text-lg font-semibold font-mono">{value}</p>
    </div>
  );
}
