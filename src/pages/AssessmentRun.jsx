import { lazy, Suspense } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, go } from "../lib/ui.jsx";
import { ageText, todayStr } from "../lib/logic.js";
import { draftKey } from "../lib/localFirst.js";
import { BT_TYPES } from "./Intake.jsx";

// The forms are large, so they load only when an assessment is opened.
const FORMS = {
  VBMAPP: lazy(() => import("../assessments/VBMapp_Assessment.jsx")),
  ABLLS: lazy(() => import("../assessments/ABLLS_Assessment.jsx")),
};

// Fill in a VB-MAPP or ABLLS-R for one child. The result is saved against the child.
export default function AssessmentRun({ type, clientId, me }) {
  const state = useLoad(async () => {
    const [client, earlier] = await Promise.all([
      run(supabase.from("clients").select("*").eq("id", clientId).single()),
      run(supabase.from("assessments").select("id").eq("client_id", clientId).eq("type", type)),
    ]);
    return { client, round: Math.min(earlier.length + 1, 4) };
  }, [clientId, type]);
  const Form = FORMS[type];
  const back = () => go(`/clients/${clientId}/assessment`);
  if (!Form) return <div className="card">Jenis asesmen tidak dikenal.</div>;
  return (
    <Loader state={state}>{({ client, round }) => (<>
      <div className="row spread" style={{ marginBottom: 12 }}>
        <div><a className="small" onClick={back}>‹ {client.full_name}</a><h1 style={{ margin: "2px 0 0" }}>{BT_TYPES[type]}</h1></div>
        <span className="small muted">Isian tersimpan otomatis di perangkat ini sampai Anda menyimpannya ke database.</span>
      </div>
      <Suspense fallback={<div className="card muted">Memuat formulir</div>}>
        <Form clientId={client.id} round={round} draftId={draftKey(`assess-${type}`, client.id)} onSaved={back}
          initial={{ nama: client.full_name, noClient: client.client_no || "", tanggalLahir: client.date_of_birth || "", usia: client.date_of_birth ? ageText(client.date_of_birth) : "",
            jenisKelamin: client.gender || "", asesor: me.full_name || "", tanggalAsesmen: todayStr() }} />
      </Suspense>
    </>)}</Loader>
  );
}
