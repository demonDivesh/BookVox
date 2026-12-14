import { Compass } from "lucide-react";
import { Link } from "react-router-dom";
import { Button, EmptyState } from "@/components/ui";

export default function NotFound() {
  return <EmptyState icon={<Compass className="h-6 w-6" />} title="Page not found" description="That page doesn’t exist." action={<Link to="/"><Button variant="primary">Back to dashboard</Button></Link>} />;
}
