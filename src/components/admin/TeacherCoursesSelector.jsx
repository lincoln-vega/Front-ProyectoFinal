import React, { useEffect, useMemo, useState } from "react";
import { BookOpen, Search, X, AlertCircle, CheckCircle2, Clock } from "lucide-react";
import { courseService } from "../../services/cursosServices";

const normalizeText = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const formatSchedule = (course) => {
  if (!course) return "";
  if (Array.isArray(course.dias) && course.dias.length > 0 && course.horaInicio) {
    return `${course.dias.join(", ")} • ${course.horaInicio} - ${course.horaFin || ""}`.trim();
  }
  return course.horario || "Horario por definir";
};

const detectLocalConflicts = (selectedCourses) => {
  for (let i = 0; i < selectedCourses.length; i += 1) {
    const a = selectedCourses[i];
    if (String(a.estado || "Activo").toLowerCase() !== "activo") continue;
    const daysA = Array.isArray(a.dias) ? a.dias : [];
    const startA = String(a.horaInicio || "").trim();
    const endA = String(a.horaFin || "").trim();
    if (!daysA.length || !startA || !endA) continue;

    for (let j = i + 1; j < selectedCourses.length; j += 1) {
      const b = selectedCourses[j];
      if (String(b.estado || "Activo").toLowerCase() !== "activo") continue;
      const daysB = Array.isArray(b.dias) ? b.dias : [];
      const startB = String(b.horaInicio || "").trim();
      const endB = String(b.horaFin || "").trim();
      if (!daysB.length || !startB || !endB) continue;

      const commonDays = daysA.filter((d) => daysB.includes(d));
      if (commonDays.length > 0 && startA < endB && endA > startB) {
        return `Cruce de horario detectado entre "${a.asignatura}" y "${b.asignatura}" (${commonDays.join(", ")}).`;
      }
    }
  }
  return "";
};

export default function TeacherCoursesSelector({
  selectedCourseIds = [],
  onChange,
  currentTeacherId = null,
  preferredArea = "",
  externalCourses = null
}) {
  const [courses, setCourses] = useState(() =>
    Array.isArray(externalCourses) ? externalCourses : courseService.getCachedCourses()
  );
  const [loading, setLoading] = useState(
    () => !Array.isArray(externalCourses) && courseService.getCachedCourses().length === 0
  );
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState("todos"); // "disponibles" | "todos"

  useEffect(() => {
    if (Array.isArray(externalCourses)) {
      setCourses(externalCourses);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    courseService
      .getCourses()
      .then((list) => {
        if (!cancelled && Array.isArray(list)) {
          setCourses(list);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [externalCourses]);

  const selectedSet = useMemo(
    () => new Set((Array.isArray(selectedCourseIds) ? selectedCourseIds : []).map(String)),
    [selectedCourseIds]
  );

  const activeCourses = useMemo(
    () =>
      (courses || []).filter((c) => String(c.estado || "Activo").toLowerCase() !== "inactivo"),
    [courses]
  );

  const availableCount = useMemo(
    () => activeCourses.filter((c) => !c.docenteId || String(c.docenteId) === String(currentTeacherId || "")).length,
    [activeCourses, currentTeacherId]
  );

  const selectedCourseObjects = useMemo(
    () => activeCourses.filter((c) => selectedSet.has(String(c.id))),
    [activeCourses, selectedSet]
  );

  const scheduleConflict = useMemo(
    () => detectLocalConflicts(selectedCourseObjects),
    [selectedCourseObjects]
  );

  const filteredCourses = useMemo(() => {
    const q = normalizeText(query);
    const prefAreaNorm = normalizeText(preferredArea);

    const list = activeCourses.filter((c) => {
      const isSelected = selectedSet.has(String(c.id));
      const isOwnedByCurrent = Boolean(currentTeacherId && String(c.docenteId || "") === String(currentTeacherId));
      const isUnassigned = !c.docenteId;

      if (filterMode === "disponibles" && !isUnassigned && !isOwnedByCurrent && !isSelected) {
        return false;
      }

      if (!q) return true;
      const haystack = normalizeText(
        `${c.id} ${c.asignatura} ${c.area} ${c.carrera} ${c.docente || ""} ${formatSchedule(c)}`
      );
      return haystack.includes(q);
    });

    // Orden inteligente: seleccionados -> disponibles del área -> otros disponibles -> reasignables
    return [...list].sort((a, b) => {
      const rank = (c) => {
        if (selectedSet.has(String(c.id))) return 0;
        const isCurrent = Boolean(currentTeacherId && String(c.docenteId || "") === String(currentTeacherId));
        if (isCurrent) return 1;
        const isAvailable = !c.docenteId;
        const matchesArea = Boolean(prefAreaNorm && normalizeText(c.area).includes(prefAreaNorm));
        if (isAvailable && matchesArea) return 2;
        if (isAvailable) return 3;
        if (matchesArea) return 4;
        return 5;
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return String(a.asignatura || "").localeCompare(String(b.asignatura || ""));
    });
  }, [activeCourses, filterMode, query, preferredArea, selectedSet, currentTeacherId]);

  const toggleCourse = (courseId) => {
    const cid = String(courseId);
    const next = selectedSet.has(cid)
      ? Array.from(selectedSet).filter((id) => id !== cid)
      : [...Array.from(selectedSet), cid];
    onChange?.(next);
  };

  return (
    <div className="md:col-span-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <span className="text-xs font-bold text-slate-800 dark:text-white">
            Cursos Asignados al Docente (Opcional)
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
            {selectedSet.size} seleccionado{selectedSet.size === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-lg p-0.5 text-[10px]">
          <button
            type="button"
            onClick={() => setFilterMode("disponibles")}
            className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
              filterMode === "disponibles"
                ? "bg-[#1E3A8A] text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
            }`}
          >
            Disponibles ({availableCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode("todos")}
            className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
              filterMode === "todos"
                ? "bg-[#1E3A8A] text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
            }`}
          >
            Todos ({activeCourses.length})
          </button>
        </div>
      </div>

      {/* Chips de cursos seleccionados */}
      {selectedCourseObjects.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedCourseObjects.map((c) => (
            <span
              key={c.id}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 text-[11px] font-semibold"
            >
              <span>{c.asignatura}</span>
              <span className="text-[10px] opacity-70 font-mono">({c.id})</span>
              <button
                type="button"
                onClick={() => toggleCourse(c.id)}
                className="ml-0.5 hover:text-rose-600 cursor-pointer"
                title="Quitar curso"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {scheduleConflict && (
        <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-[11px] font-semibold flex items-start gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{scheduleConflict}</span>
        </div>
      )}

      {/* Buscador de cursos */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar curso por nombre, código o área..."
          className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 dark:text-white focus:outline-hidden focus:ring-1 focus:ring-blue-500"
        />
      </div>

      {/* Lista seleccionable */}
      <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900">
        {loading ? (
          <div className="p-4 text-center text-xs text-slate-400">Cargando cursos del catálogo...</div>
        ) : filteredCourses.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400">
            {filterMode === "disponibles"
              ? "No hay cursos sin docente disponibles. Cambia a 'Todos' si deseas reasignar un curso existente."
              : "No se encontraron cursos con ese filtro."}
          </div>
        ) : (
          filteredCourses.map((course) => {
            const isChecked = selectedSet.has(String(course.id));
            const isOwnedByCurrent = Boolean(
              currentTeacherId && String(course.docenteId || "") === String(currentTeacherId)
            );
            const isAvailable = !course.docenteId;

            return (
              <label
                key={course.id}
                className={`flex items-start gap-2.5 px-3 py-2 text-xs cursor-pointer transition-colors ${
                  isChecked
                    ? "bg-blue-50/70 dark:bg-blue-950/30"
                    : "hover:bg-slate-50 dark:hover:bg-white/5"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleCourse(course.id)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-semibold text-slate-800 dark:text-white truncate">
                      {course.asignatura}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">{course.id}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatSchedule(course)}
                    </span>
                    {course.area && <span>• {course.area}</span>}
                  </div>
                  <div className="mt-1">
                    {isAvailable ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" /> Disponible (Sin docente)
                      </span>
                    ) : isOwnedByCurrent ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
                        Asignado actualmente a este docente
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                        Titular actual: {course.docente || course.docenteId} (se reasignará)
                      </span>
                    )}
                  </div>
                </div>
              </label>
            );
          })
        )}
      </div>

      <p className="text-[10px] text-slate-400 dark:text-slate-500">
        Al guardar, el sistema sincroniza automáticamente los cursos seleccionados en Horarios y en el perfil del docente.
      </p>
    </div>
  );
}
