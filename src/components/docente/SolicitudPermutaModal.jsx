import React, { useState, useEffect } from "react";
import {
  ArrowRightLeft,
  BookOpen,
  FileText,
  Upload,
  CheckCircle2,
  X,
  Eye,
  FileCheck,
  Loader2,
  AlertTriangle
} from "lucide-react";
import { courseService, incidentService, userService } from "../../services/api";
import { uploadFileToStorage } from "../../lib/supabase";
import FilePreviewModal from "../shared/FilePreviewModal";
import SearchableSelect from "../shared/SearchableSelect";

const MAX_JUSTIFICANTE_BYTES = 5 * 1024 * 1024; // 5 MB bucket justificantes-docentes
const DEFAULT_MATERIA_GENERAL = "Sin curso asignado / General";
const DEFAULT_HORARIO_GENERAL = "No especificado";

const normalizeName = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/^(prof\.|profesora|profesor|dra\.|dr\.|ing\.|lic\.|mg\.)\s*/i, "")
    .trim();

const matchesTeacherName = (courseTeacher, teacherName) => {
  const assigned = normalizeName(courseTeacher);
  const logged = normalizeName(teacherName);
  if (!assigned || !logged) return false;
  if (assigned === logged || assigned.includes(logged) || logged.includes(assigned)) return true;
  const assignedWords = assigned.split(/\s+/).filter(Boolean);
  const loggedWords = logged.split(/\s+/).filter(Boolean);
  const shared = loggedWords.filter((w) => assignedWords.includes(w));
  return shared.length >= 2;
};

const formatCourseSchedule = (course) => {
  if (!course) return DEFAULT_HORARIO_GENERAL;
  if (course.horario) return course.horario;
  if (Array.isArray(course.dias) && course.horaInicio) {
    return `${course.dias.join(", ")} ${course.horaInicio} - ${course.horaFin || ""}`.trim();
  }
  return DEFAULT_HORARIO_GENERAL;
};

const isPermutaType = (tipo) => {
  const lower = String(tipo || "").toLowerCase();
  return lower.includes("permuta") || lower.includes("reemplazo");
};

export default function SolicitudPermutaModal({
  isOpen,
  onClose,
  onSuccess,
  currentTeacherName,
  currentTeacherId,
  currentTeacherEmail
}) {
  const [courses, setCourses] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [teacherProfile, setTeacherProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [sustentoFile, setSustentoFile] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const [formData, setFormData] = useState({
    tipo: "Solicitud de Permuta / Reemplazo",
    cursoId: "",
    materia: "",
    horario: "",
    motivo: "",
    docentePropuesto: ""
  });

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setSustentoFile(null);
    setPreviewOpen(false);
    setError("");

    async function loadData() {
      try {
        setLoading(true);
        const resolvedEmail = (currentTeacherEmail || localStorage.getItem("userEmail") || "").trim().toLowerCase();
        const resolvedId = (currentTeacherId || localStorage.getItem("userId") || "").trim();
        const resolvedName = (currentTeacherName || localStorage.getItem("userName") || "").trim();

        const [allCourses, allUsers, profileFromApi] = await Promise.all([
          courseService.getCourses(),
          userService.getUsers(),
          resolvedEmail ? userService.getUserByEmail(resolvedEmail).catch(() => null) : Promise.resolve(null)
        ]);

        if (cancelled) return;

        const safeCourses = Array.isArray(allCourses) ? allCourses : [];
        const safeUsers = Array.isArray(allUsers) ? allUsers : [];

        const matchedProfile =
          profileFromApi ||
          safeUsers.find(
            (u) =>
              (resolvedId && String(u.id) === resolvedId) ||
              (resolvedEmail && String(u.correo || "").trim().toLowerCase() === resolvedEmail)
          ) ||
          null;

        setTeacherProfile(matchedProfile);

        const activeTeacherId = String(matchedProfile?.id || resolvedId || "").trim();
        const activeTeacherFullName = matchedProfile
          ? `${matchedProfile.nombres || ""} ${matchedProfile.apellidos || ""}`.trim() || resolvedName
          : resolvedName;

        const assignedIds = new Set(
          (Array.isArray(matchedProfile?.cursosAsignados) ? matchedProfile.cursosAsignados : [])
            .map((c) => (typeof c === "object" && c !== null ? c.id : c))
            .filter(Boolean)
            .map(String)
        );

        // Filtrar únicamente los cursos activos asignados al docente conectado
        const myCourses = safeCourses.filter((c) => {
          if (String(c.estado || "Activo").toLowerCase() === "inactivo") return false;
          return (
            (activeTeacherId && String(c.docenteId || "") === activeTeacherId) ||
            assignedIds.has(String(c.id)) ||
            matchesTeacherName(c.docente, activeTeacherFullName)
          );
        });

        setCourses(myCourses);

        const teacherUsers = safeUsers.filter((u) => {
          const r = String(u.rol || "").toLowerCase();
          return (r === "docente" || r === "profesor" || r === "profesora") && String(u.id) !== activeTeacherId;
        });
        setTeachers(teacherUsers);

        if (myCourses.length > 0) {
          const firstCourse = myCourses[0];
          setFormData({
            tipo: "Solicitud de Permuta / Reemplazo",
            cursoId: firstCourse.id,
            materia: firstCourse.asignatura || "",
            horario: formatCourseSchedule(firstCourse),
            motivo: "",
            docentePropuesto: ""
          });
        } else {
          // Capa 1A: Sin cursos asignados -> permitir incidencias administrativas/generales sin crashear
          setFormData({
            tipo: "Inasistencia por Salud / Médica",
            cursoId: "",
            materia: DEFAULT_MATERIA_GENERAL,
            horario: DEFAULT_HORARIO_GENERAL,
            motivo: "",
            docentePropuesto: ""
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "No se pudieron cargar los datos de cursos y docentes.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadData();
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentTeacherName, currentTeacherId, currentTeacherEmail]);

  if (!isOpen) return null;

  const hasAssignedCourses = courses.length > 0;
  const requiresCourse = isPermutaType(formData.tipo);

  const handleTipoChange = (e) => {
    const nextTipo = e.target.value;
    setError("");
    setFormData((prev) => {
      if (isPermutaType(nextTipo) && !prev.cursoId && courses.length > 0) {
        const firstCourse = courses[0];
        return {
          ...prev,
          tipo: nextTipo,
          cursoId: firstCourse.id,
          materia: firstCourse.asignatura || "",
          horario: formatCourseSchedule(firstCourse)
        };
      }
      return { ...prev, tipo: nextTipo };
    });
  };

  const handleCourseChange = (courseId) => {
    if (!courseId) {
      setFormData((prev) => ({
        ...prev,
        cursoId: "",
        materia: DEFAULT_MATERIA_GENERAL,
        horario: DEFAULT_HORARIO_GENERAL
      }));
      return;
    }
    const selected = courses.find((c) => c.id === courseId);
    setFormData((prev) => ({
      ...prev,
      cursoId: selected?.id || "",
      materia: selected?.asignatura || DEFAULT_MATERIA_GENERAL,
      horario: formatCourseSchedule(selected)
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (requiresCourse && !formData.cursoId) {
      setError(
        "Para solicitar una Permuta / Reemplazo necesitas tener un curso asignado. " +
          "Selecciona una incidencia general o solicita a Administración la asignación de tus cursos."
      );
      return;
    }

    try {
      setSubmitting(true);
      setError("");

      let uploaded = null;
      if (sustentoFile) {
        uploaded = await uploadFileToStorage(
          "justificantes-docentes",
          sustentoFile,
          formData.cursoId || "incidencias-generales"
        );
      }

      const currentIncidents = (await incidentService.getIncidents()) || [];
      const maxIncNum = currentIncidents.reduce((maxAcc, inc) => {
        const digits = String(inc?.id || "").replace(/\D/g, "");
        const parsed = digits ? parseInt(digits, 10) : 0;
        return parsed > maxAcc ? parsed : maxAcc;
      }, 0);
      const newId = `INC-${String(maxIncNum + 1).padStart(3, "0")}`;

      const now = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      const fechaHoraActual = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

      const resolvedTeacherName =
        (teacherProfile && `${teacherProfile.nombres || ""} ${teacherProfile.apellidos || ""}`.trim()) ||
        currentTeacherName ||
        localStorage.getItem("userName") ||
        "Docente Titular";
      const resolvedTeacherId = teacherProfile?.id || currentTeacherId || localStorage.getItem("userId") || null;
      const resolvedEmail = teacherProfile?.correo || currentTeacherEmail || localStorage.getItem("userEmail") || null;
      const resolvedDni = teacherProfile?.dni || null;

      const cleanCourseId = formData.cursoId ? String(formData.cursoId).trim() : null;

      const newIncident = {
        id: newId,
        docenteId: resolvedTeacherId,
        docente: resolvedTeacherName,
        dni: resolvedDni,
        correo: resolvedEmail,
        tipo: formData.tipo,
        fechaPresentacion: fechaHoraActual,
        materia: cleanCourseId ? formData.materia : DEFAULT_MATERIA_GENERAL,
        cursoId: cleanCourseId,
        horario: cleanCourseId ? formData.horario || DEFAULT_HORARIO_GENERAL : DEFAULT_HORARIO_GENERAL,
        motivo: formData.motivo,
        archivoNombre: uploaded?.fileName || sustentoFile?.name || "sin_adjunto.pdf",
        archivoUrl: uploaded?.url || null,
        archivoPath: uploaded?.path || null,
        docentePropuesto: requiresCourse ? formData.docentePropuesto || null : null,
        estado: "Pendiente"
      };

      const saved = await incidentService.saveIncident(newIncident);
      if (onSuccess) {
        onSuccess(saved || newIncident);
      }
      onClose();
    } catch (err) {
      setError(err.message || "No se pudo registrar la solicitud en Supabase.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-xl w-full border border-slate-200 dark:border-white/10 overflow-hidden my-8 animate-in fade-in duration-200"
        role="dialog"
        aria-modal="true"
      >
        {/* ENCABEZADO */}
        <div className="bg-[#1E3A8A] text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-white/10 rounded-xl">
              <ArrowRightLeft className="w-5 h-5 text-blue-200" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight">
                Solicitar Permuta o Justificación Docente
              </h2>
              <p className="text-xs text-blue-200">
                Registra sustento digital en Supabase Storage para aprobación de Coordinación
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 font-semibold">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-6 text-center text-slate-400">Cargando tus cursos asignados...</div>
          ) : (
            <>
              {!hasAssignedCourses && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold">Aún no tienes cursos asignados en el ciclo vigente</p>
                    <p className="text-[11px] leading-relaxed opacity-90">
                      Puedes registrar una justificación o incidencia administrativa general. Las solicitudes de
                      <strong> Permuta / Reemplazo</strong> se habilitarán cuando Administración te asigne al menos un curso.
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Tipo de Solicitud *
                  </label>
                  <select
                    value={formData.tipo}
                    onChange={handleTipoChange}
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 text-slate-800 dark:text-white"
                  >
                    <option value="Solicitud de Permuta / Reemplazo" disabled={!hasAssignedCourses}>
                      Solicitud de Permuta / Reemplazo {!hasAssignedCourses ? "(Requiere curso asignado)" : ""}
                    </option>
                    <option value="Inasistencia por Salud / Médica">Justificación por Salud / Médica</option>
                    <option value="Tardanza Justificada">Justificación de Tardanza</option>
                    <option value="Incidencia Administrativa / General">Incidencia / Justificación General</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                    Curso Afectado {requiresCourse ? "*" : "(Opcional)"}
                  </label>
                  {hasAssignedCourses ? (
                    <SearchableSelect
                      value={formData.cursoId}
                      onChange={handleCourseChange}
                      emptyOptionLabel={requiresCourse ? null : "Sin curso específico (Incidencia General)"}
                      placeholder="Buscar en mis cursos asignados..."
                      options={courses.map((c) => ({
                        value: c.id,
                        label: c.asignatura,
                        sublabel: `${formatCourseSchedule(c)} • ${c.id}`,
                        searchText: `${c.id} ${c.asignatura || ""} ${c.area || ""}`
                      }))}
                    />
                  ) : (
                    <div className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-500 dark:text-slate-400 font-medium">
                      {DEFAULT_MATERIA_GENERAL}
                    </div>
                  )}
                </div>
              </div>

              {requiresCourse && hasAssignedCourses && (
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Docente de Reemplazo Sugerido (opcional):
                  </label>
                  <SearchableSelect
                    value={formData.docentePropuesto}
                    onChange={(val) => setFormData({ ...formData, docentePropuesto: val })}
                    emptyOptionLabel="-- Dejar que Coordinación Académica asigne --"
                    options={teachers.map((teacher) => ({
                      value: `Prof. ${teacher.nombres} ${teacher.apellidos}`,
                      label: `${teacher.nombres} ${teacher.apellidos}`,
                      sublabel: teacher.correo,
                      searchText: `${teacher.dni || ""} ${teacher.correo || ""}`
                    }))}
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  Motivo o Sustento de la Solicitud *
                </label>
                <textarea
                  required
                  rows={3}
                  value={formData.motivo}
                  onChange={(e) => setFormData({ ...formData, motivo: e.target.value })}
                  placeholder="Detalle la razón de la permuta o justificación médica/laboral..."
                  className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 text-slate-800 dark:text-white"
                />
              </div>

              {/* SUBIDA REAL DE SUSTENTO PDF / IMAGEN + PREVISUALIZADOR */}
              <div className="space-y-2">
                <label className="block font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  Adjuntar Documento de Sustento (PDF o Imagen • máx. 5 MB)
                </label>

                <label className="flex items-center justify-between gap-2 p-3 rounded-xl border border-dashed border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-white/5 hover:border-blue-500 cursor-pointer transition-colors">
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (f && f.size > MAX_JUSTIFICANTE_BYTES) {
                        setError("El archivo supera el límite máximo de 5 MB para justificantes.");
                        e.target.value = "";
                        return;
                      }
                      setError("");
                      setSustentoFile(f);
                    }}
                  />
                  <span className="flex items-center gap-2 truncate text-slate-600 dark:text-slate-300">
                    {sustentoFile ? (
                      <>
                        <FileCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                        <span className="font-bold text-emerald-700 dark:text-emerald-300 truncate">
                          {sustentoFile.name} ({(sustentoFile.size / 1024).toFixed(0)} KB)
                        </span>
                      </>
                    ) : (
                      <span>Haz clic para adjuntar certificado médico o constancia en PDF/Imagen...</span>
                    )}
                  </span>
                  <span className="font-extrabold text-blue-600 dark:text-blue-400 underline shrink-0">
                    {sustentoFile ? "Cambiar" : "Examinar"}
                  </span>
                </label>

                {sustentoFile && (
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 font-extrabold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Previsualizar sustento</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || loading || (requiresCourse && !formData.cursoId)}
              className="inline-flex items-center space-x-2 px-5 py-2.5 bg-[#1E3A8A] hover:bg-blue-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{submitting ? "Subiendo y enviando..." : "Enviar Solicitud a Coordinación"}</span>
            </button>
          </div>
        </form>
      </div>

      <FilePreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`Sustento Adjunto — ${formData.tipo}`}
        subtitle={`${formData.materia || DEFAULT_MATERIA_GENERAL} • Vista previa antes de enviar`}
        fileName={sustentoFile?.name || "sustento.pdf"}
        localFile={sustentoFile}
      />
    </div>
  );
}
