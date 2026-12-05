import { createContext, useContext } from 'react'

/**
 * The framework whose roadmap the register shows and links to (one current roadmap per framework, alinha#198).
 * `undefined` is the default roadmap the server picks (NIS2/QNRCS when there is one), as before roadmaps were per
 * framework. The page sets it from `?roadmap=`; the picker, the "moved up" notice and the save read it here.
 */
export const RoadmapFrameworkContext = createContext<string | undefined>(undefined)

export const useRoadmapFramework = () => useContext(RoadmapFrameworkContext)

/** The URL parameter that holds the chosen framework. */
export const ROADMAP_PARAM = 'roadmap'
