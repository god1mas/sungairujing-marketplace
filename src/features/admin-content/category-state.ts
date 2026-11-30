export type CategoryActionState = {
  success: boolean;
  message: string;
  persisted?: boolean;
};

export const initialCategoryState: CategoryActionState = {
  success: false,
  message: "",
};
