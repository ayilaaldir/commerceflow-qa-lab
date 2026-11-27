export function scenario(
  id: string,
  title: string,
  requirements: string,
  expected: string,
  tags: string = "",
): [
  string,
  { tag: string[]; annotation: { type: string; description: string }[] },
] {
  return [
    id + " " + title,
    {
      tag: tags.split(" ").filter(Boolean),
      annotation: [
        { type: "requirements", description: requirements },
        { type: "expected", description: expected },
      ],
    },
  ];
}
