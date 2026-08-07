"use client";

import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import Papa from "papaparse";
import type { AppUser, DataConsoleData, TenantData } from "@/lib/types";
import { dismissInvalidImportErrorsAction, ingestCsvAction, mapServiceAliases } from "@/app/data/actions";
import { compatibleRecordTypes, missingRequiredFieldMappings, templates, resolveColumnMap, requiredFields, type CsvTemplateId, type ImportRecordType, type ColumnMap } from "@/lib/import/templates";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_ERROR } from "@/lib/uploadLimits";
import { serviceCategoryLabel } from "@/lib/serviceCategories";
import { formatCurrency, formatNumber } from "@/lib/format";

const recordTypes: ImportRecordType[] = ["appointments", "transactions", "memberships"];
const recordTypeLabels: Record<ImportRecordType, string> = {
  appointments: "Appointments",
  transactions: "Transactions",
  memberships: "Memberships",
};

type PreviewRow = Record<string, string>;

function IngestSubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <button disabled={pending || disabled} className="rounded bg-[#1C4E80] px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-white disabled:cursor-not-allowed disabled:opacity-60">{pending ? "Importing — do not close" : "Validate / Ingest"}</button>;
}
function MappingSubmitButton({ count }: { count: number }) {
  const { pending } = useFormStatus();
  return <button disabled={pending || count === 0} className="rounded bg-[#1C4E80] px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-white disabled:cursor-not-allowed disabled:opacity-60">{pending ? "Mapping..." : `Map ${count} selected`}</button>;
}
function DismissImportErrorsButton({ count }: { count: number }) {
  const { pending } = useFormStatus();
  return <button disabled={pending} className="rounded border border-line px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-[#1C4E80] disabled:cursor-wait disabled:opacity-60">{pending ? "Dismissing..." : `Dismiss ${count} errors`}</button>;
}



export default function DataConsole({ tenant, data, profile }: { tenant: TenantData; data: DataConsoleData; profile: AppUser }) {
  const [recordType, setRecordType] = useState<ImportRecordType>("appointments");
  const [templateId, setTemplateId] = useState<CsvTemplateId>("boulevard");
  const [headers, setHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [columnMap, setColumnMap] = useState<ColumnMap>({});
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [serviceMappings, setServiceMappings] = useState<Record<string, string>>({});
  const canUpload = profile.role === "admin" || profile.role === "owner";

  const fields = useMemo(() => {
    const base = [...requiredFields[recordType]];
    const optional = Object.keys(columnMap).filter((field) => !base.includes(field as keyof ColumnMap));
    return Array.from(new Set([...base, ...optional])) as Array<keyof ColumnMap>;
  }, [recordType, columnMap]);

  const missingRequiredFields = useMemo(
    () => missingRequiredFieldMappings(headers, columnMap, recordType),
    [headers, columnMap, recordType],
  );
  const suggestedRecordType = useMemo(
    () => compatibleRecordTypes(headers, templates[templateId]).find((type) => type !== recordType),
    [headers, templateId, recordType],
  );
  const dismissibleImports = useMemo(
    () => data.importLogs.filter((log) => log.rowsOk === 0 && data.importErrors.some((error) => error.importId === log.id)),
    [data.importLogs, data.importErrors],
  );

  function changeTemplate(next: CsvTemplateId) {
    setTemplateId(next);
    if (selectedFile) {
      void previewFile(selectedFile, next, recordType);
    } else {
      setColumnMap({});
    }
  }

  function changeRecordType(next: ImportRecordType) {
    setRecordType(next);
    if (selectedFile) {
      void previewFile(selectedFile, templateId, next);
    } else {
      setColumnMap({});
    }
  }

  async function previewFile(file: File | null, nextTemplate = templateId, nextRecordType = recordType) {
    if (!file) {
      setSelectedFile(null);
      setHeaders([]);
      setPreviewRows([]);
      setColumnMap({});
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setSelectedFile(null);
      setHeaders([]);
      setPreviewRows([]);
      setColumnMap({});
      alert(MAX_UPLOAD_ERROR);
      return;
    }
    const text = await file.text();
    const parsed = Papa.parse<PreviewRow>(text, { header: true, skipEmptyLines: true, transformHeader: (header) => header.trim() });
    let csvHeaders = parsed.meta.fields ?? [];
    let rows = parsed.data.filter((row) => Object.values(row).some((v) => String(v ?? "").trim()));
    // Run preprocess to generate synthetic columns and filter summary rows
    const template = templates[nextTemplate];
    if (template.preprocess) {
      rows = template.preprocess(rows, nextRecordType) as PreviewRow[];
    }
    // Derive headers from preprocessed rows (includes synthetic columns like "Item Name", "Appointment Start")
    if (rows.length > 0) {
      csvHeaders = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
    }
    setHeaders(csvHeaders);
    setPreviewRows(rows.slice(0, 5));
    setColumnMap(resolveColumnMap(csvHeaders, template.columnMaps[nextRecordType]));
  }

  return (
    <div className="space-y-6">
      <section className="rounded-md border border-line bg-card p-4">
        <h2 className="section-title">Data health</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <p className="text-xs text-ink-muted">Data current through</p>
            <p className="text-sm font-medium text-ink">{data.latestDataCurrentThrough ?? "No data"}</p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">Latest import</p>
            <p className="text-sm font-medium text-ink">
              {tenant.dataHealth.latestImportFinishedAt ? new Date(tenant.dataHealth.latestImportFinishedAt).toLocaleString() : "No completed import"}
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">Unresolved import errors</p>
            <p className="text-sm font-semibold tabular-nums text-ink">{formatNumber(tenant.dataHealth.unresolvedImportErrors)}</p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">Unmapped revenue</p>
            <p className="text-sm font-semibold tabular-nums text-ink">{formatCurrency(tenant.dataHealth.unmappedRevenue)}</p>
            <p className="text-xs text-ink-faint">{formatNumber(data.unmappedServices.length)} service names</p>
          </div>
        </div>
        {tenant.dataHealth.unresolvedImportErrors > 0 || data.unmappedServices.length > 0 ? (
          <div className="mt-3 divide-y divide-line rounded border border-line">
            {tenant.dataHealth.unresolvedImportErrors > 0 ? (
              <a href="#error-queue" className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-[#1C4E80]">
                <span>Review unresolved import errors</span>
                <span className="font-semibold tabular-nums">{formatNumber(tenant.dataHealth.unresolvedImportErrors)}</span>
              </a>
            ) : null}
            {data.unmappedServices.length > 0 ? (
              <a href="#map-services" className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-[#1C4E80]">
                <span>Map uncategorized services</span>
                <span className="font-semibold tabular-nums">{formatCurrency(tenant.dataHealth.unmappedRevenue)}</span>
              </a>
            ) : null}
          </div>
        ) : <p className="mt-3 text-sm text-ink-muted">No unresolved import errors or service names awaiting mapping.</p>}
      </section>

      <section className="bg-card border border-line rounded-md p-4">
        <h2 className="section-title mb-3">CSV Upload</h2>
        {canUpload ? (
          <form action={ingestCsvAction} className="space-y-4">
            <input type="hidden" name="tenantId" value={tenant.tenantId} />
            <input type="hidden" name="columnMap" value={JSON.stringify(columnMap)} />
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Record type<select name="recordType" value={recordType} onChange={(event) => changeRecordType(event.target.value as ImportRecordType)} className="mt-1 w-full rounded border border-line px-2 py-2 text-sm normal-case text-ink"><option value="appointments">Appointments</option><option value="transactions">Transactions</option><option value="memberships">Memberships</option></select></label>
              <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Template<select name="templateId" value={templateId} onChange={(event) => changeTemplate(event.target.value as CsvTemplateId)} className="mt-1 w-full rounded border border-line px-2 py-2 text-sm normal-case text-ink"><option value="boulevard">Boulevard</option><option value="generic">Generic</option></select></label>
              <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">CSV file<input name="file" type="file" accept=".csv,text/csv" required onChange={(event) => { const file = event.currentTarget.files?.[0] ?? null; setSelectedFile(file); void previewFile(file); }} className="mt-1 block w-full text-xs normal-case text-ink-muted" /></label>
            </div>

            <div className="grid gap-2 md:grid-cols-2">
              {fields.map((field) => (
                <label key={field} className="text-xs text-ink-muted">{field}<select value={columnMap[field] ?? ""} onChange={(event) => setColumnMap((current) => ({ ...current, [field]: event.target.value || undefined }))} className="mt-1 w-full rounded border border-line px-2 py-1.5 text-sm text-ink"><option value="">Unmapped</option>{headers.map((header) => <option key={header} value={header}>{header}</option>)}</select></label>
              ))}
            </div>

            {selectedFile && missingRequiredFields.length > 0 && <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">This file cannot be imported as {recordTypeLabels[recordType]} until you map: {missingRequiredFields.join(", ")}.{suggestedRecordType ? <> It appears compatible with <button type="button" onClick={() => changeRecordType(suggestedRecordType)} className="font-bold underline">{recordTypeLabels[suggestedRecordType]}</button>.</> : ""}</div>}

            {previewRows.length > 0 && <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-xs"><thead><tr>{headers.map((header) => <th key={header} className="px-2 py-1 text-left">{header}</th>)}</tr></thead><tbody>{previewRows.map((row, index) => <tr key={index}>{headers.map((header) => <td key={header} className="border-b border-line px-2 py-1 text-ink-muted">{row[header]}</td>)}</tr>)}</tbody></table></div>}

            <IngestSubmitButton disabled={!selectedFile || missingRequiredFields.length > 0} />
          </form>
        ) : <p className="text-sm text-ink-muted">Owner or admin access is required to upload data. Staff can view import status only.</p>}
      </section>

      <section className="bg-card border border-line rounded-md p-4">
        <h2 className="section-title mb-3">Import Logs</h2>
        <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-sm"><thead><tr><th className="px-3 py-2 text-left">File</th><th className="px-3 py-2 text-left">Status</th><th className="px-3 py-2 text-right">OK</th><th className="px-3 py-2 text-right">Errors</th><th className="px-3 py-2 text-left">Finished</th></tr></thead><tbody>{data.importLogs.map((log) => <tr key={log.id} className="border-b border-line"><td className="px-3 py-2 text-ink">{log.filename}</td><td className="px-3 py-2 text-ink-muted">{log.status}</td><td className="px-3 py-2 text-right tabular-nums">{log.rowsOk}</td><td className="px-3 py-2 text-right tabular-nums">{log.rowsError}</td><td className="px-3 py-2 text-ink-muted">{log.finishedAt ?? ""}</td></tr>)}</tbody></table></div>
      </section>

      <section id="error-queue" className="scroll-mt-4 bg-card border border-line rounded-md p-4">
        <h2 className="section-title mb-3">Error Queue</h2>
        {data.importErrors.length ? <div className="space-y-3">{canUpload && dismissibleImports.map((log) => { const count = data.importErrors.filter((error) => error.importId === log.id).length; return <form key={log.id} action={dismissInvalidImportErrorsAction} className="flex flex-wrap items-center justify-between gap-3 rounded border border-line p-3 text-sm"><input type="hidden" name="tenantId" value={tenant.tenantId} /><input type="hidden" name="importId" value={log.id} /><span><b>{log.filename}</b> has no successful rows.</span><DismissImportErrorsButton count={count} /></form>; })}{data.importErrors.map((error) => <div key={error.id} className="border-b border-line py-2 text-sm"><div className="font-bold text-ink">Row {error.rowNumber}: {error.error}</div><pre className="mt-1 whitespace-pre-wrap text-xs text-ink-muted">{JSON.stringify(error.raw, null, 2)}</pre></div>)}</div> : <p className="text-sm text-ink-muted">No unresolved import errors.</p>}
      </section>

      <section id="map-services" className="scroll-mt-4 bg-card border border-line rounded-md p-4">
        <div className="mb-3"><h2 className="section-title">Map Services</h2><p className="mt-1 text-sm text-ink-muted">Map exact Boulevard item names to a category. A saved mapping updates matching historical sales, applies to future imports, and recomputes dashboard rollups.</p></div>
        {data.unmappedServices.length ? (
          canUpload ? (
            <form action={mapServiceAliases} className="space-y-3">
              <input type="hidden" name="tenantId" value={tenant.tenantId} />
              <input type="hidden" name="mappings" value={JSON.stringify(data.unmappedServices.flatMap((rawName) => serviceMappings[rawName] ? [{ rawName, serviceCatalogId: serviceMappings[rawName] }] : []))} />
              <div className="max-h-[36rem] overflow-auto rounded border border-line">
                <table className="w-full min-w-[620px] text-sm"><thead className="sticky top-0 bg-card"><tr><th className="px-3 py-2 text-left">Boulevard item</th><th className="px-3 py-2 text-left">Map to</th></tr></thead><tbody>{data.unmappedServices.map((rawName) => <tr key={rawName} className="border-t border-line"><td className="px-3 py-2 text-ink">{rawName}</td><td className="px-3 py-2"><select value={serviceMappings[rawName] ?? ""} onChange={(event) => setServiceMappings((current) => ({ ...current, [rawName]: event.target.value }))} className="w-full rounded border border-line px-2 py-2 text-sm text-ink"><option value="">Leave unmapped</option>{data.serviceCatalog.map((item) => <option key={item.id} value={item.id}>{serviceCategoryLabel(item.category)}: {item.name}</option>)}</select></td></tr>)}</tbody></table>
              </div>
              <div className="flex items-center justify-between gap-3"><p className="text-xs text-ink-muted">Leave uncertain items unmapped. They remain visible for review instead of being reported as Other.</p><MappingSubmitButton count={Object.values(serviceMappings).filter(Boolean).length} /></div>
            </form>
          ) : <p className="text-sm text-ink-muted">Owner or admin access is required to map services.</p>
        ) : <p className="text-sm text-ink-muted">All transaction items are mapped.</p>}
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="bg-card border border-line rounded-md p-4"><h2 className="section-title mb-3">Who Can See What</h2><ul className="space-y-2 text-sm text-ink-muted"><li><b className="text-ink">Owner:</b> Own tenant data, upload controls, service requests.</li><li><b className="text-ink">Staff:</b> Read-only operational data, no upload controls, no comp data.</li><li><b className="text-ink">Benchmark Admin:</b> All tenants and internal authoring tools.</li><li><b className="text-ink">Current tier:</b> {tenant.tier}</li></ul></div>
        <div className="bg-card border border-line rounded-md p-4"><h2 className="section-title mb-3">Privacy Center</h2><p className="text-sm text-ink-muted">Patient identifiers are hashed per tenant. Names, DOBs, email, phone, and address are not persisted.</p></div>
      </section>

      <section className="bg-card border border-line rounded-md p-4"><h2 className="section-title mb-3">Export Center</h2><div className="flex flex-wrap gap-2">{recordTypes.map((type) => <a key={type} href={`/data/export?type=${type}&tenant=${tenant.id}`} className="rounded border border-line px-3 py-2 text-sm text-[#1C4E80]">Export {type}</a>)}</div></section>
    </div>
  );
}
