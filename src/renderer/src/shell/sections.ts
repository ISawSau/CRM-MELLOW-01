/** Secciones de la barra lateral (SPEC §7). */
export interface Section {
  id: string
  label: string
  /** Si la sección es una entidad del motor de datos, su id. */
  entity?: string
  /** Icono de la barra lateral (nombre del catálogo); sin él, el de serie. */
  icon?: string
}

export interface SectionGroup {
  num: string
  title: string
  sections: Section[]
}

export const SECTION_GROUPS: SectionGroup[] = [
  {
    num: '01',
    title: 'principal',
    sections: [
      { id: 'inicio', label: 'Inicio' },
      // Biblioteca y lector (fase 15, D-123): página propia sobre la entidad `libro`.
      { id: 'biblioteca', label: 'Biblioteca', entity: 'libro' },
    ],
  },
  {
    num: '02',
    title: 'día a día',
    sections: [
      { id: 'tareas', label: 'Tareas', entity: 'tarea' },
      { id: 'notas', label: 'Notas', entity: 'nota' },
      { id: 'contactos', label: 'Contactos', entity: 'contacto' },
      { id: 'finanzas', label: 'Finanzas' },
      { id: 'noticias', label: 'Noticias' },
      { id: 'mercados', label: 'Mercados' },
    ],
  },
]

export const SETTINGS_SECTION: Section = { id: 'ajustes', label: 'Ajustes' }
export const TRASH_SECTION: Section = { id: 'papelera', label: 'Papelera' }

export const ALL_SECTIONS: Section[] = [
  ...SECTION_GROUPS.flatMap((g) => g.sections),
  TRASH_SECTION,
  SETTINGS_SECTION,
]

/** Grupo de la barra lateral con las colecciones del usuario (fase 12). */
export function withCollections(custom: { id: string; label: string }[]): {
  groups: SectionGroup[]
  all: Section[]
} {
  const groups = custom.length
    ? [
        ...SECTION_GROUPS,
        {
          num: '03',
          title: 'colecciones',
          sections: custom.map((e) => ({ id: e.id, label: e.label, entity: e.id })),
        },
      ]
    : SECTION_GROUPS
  return { groups, all: [...groups.flatMap((g) => g.sections), TRASH_SECTION, SETTINGS_SECTION] }
}
