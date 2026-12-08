import type { VersionDetail, VersionQuestion } from "@pp/common"

export const IDS = {
  test: "00000000-0000-4000-8000-0000000000a0",
  version: "00000000-0000-4000-8000-0000000000a1",
  section: "00000000-0000-4000-8000-0000000000b1",
  group: "00000000-0000-4000-8000-0000000000c1",
  q1: "00000000-0000-4000-8000-0000000000d1",
  q2: "00000000-0000-4000-8000-0000000000d2",
}

export function questionOf(
  over: Partial<VersionQuestion> = {},
): VersionQuestion {
  return {
    id: IDS.q1,
    questionKey: "q1",
    ordinal: 1,
    prompt: "What is the area of this rectangle?",
    promptBlocks: null,
    type: "single_choice",
    points: 1,
    tags: ["area"],
    figure: { kind: "rect", w: 8, h: 5 },
    locked: false,
    solutionBlocks: null,
    choices: [
      {
        id: "00000000-0000-4000-8000-0000000000e1",
        label: "40 cm²",
        labelBlocks: null,
        isCorrect: true,
        imageSvg: null,
      },
      {
        id: "00000000-0000-4000-8000-0000000000e2",
        label: "13 cm²",
        labelBlocks: null,
        isCorrect: false,
        imageSvg: null,
      },
    ],
    ...over,
  }
}

/** One geometry section, one group, two questions; draft v2 at revision 3. */
export function versionDetail(
  over: Partial<VersionDetail> = {},
): VersionDetail {
  return {
    versionId: IDS.version,
    testId: IDS.test,
    slug: "shapes",
    version: 2,
    revision: 3,
    published: false,
    title: "Shapes and Angles",
    level: "primary-step-2",
    durationSeconds: 600,
    sections: [
      {
        id: IDS.section,
        ordinal: 1,
        title: "Geometry",
        type: "geometry",
        durationSeconds: 600,
        navigation: "free",
        allowAnswerChange: true,
        playback: null,
        instructions: ["You can move between questions."],
        groups: [
          {
            id: IDS.group,
            ordinal: 1,
            stimulus: null,
            questions: [
              questionOf(),
              questionOf({
                id: IDS.q2,
                questionKey: "q2",
                ordinal: 2,
                prompt: "Which picture shows a triangle?",
                figure: null,
                tags: [],
              }),
            ],
          },
        ],
      },
    ],
    ...over,
  }
}
