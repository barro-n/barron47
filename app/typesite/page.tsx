import { Entry, type PageProps } from "@/app/workspace/Entry";

export default function Page(props: PageProps) {
  return <Entry {...props} app="typesite" />;
}
