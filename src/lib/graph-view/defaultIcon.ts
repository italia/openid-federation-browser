export const defaultNodeIcon = (): string => {
  const base = import.meta.env.BASE_URL || "/";
  return `${base}it-help-circle.svg`;
};
