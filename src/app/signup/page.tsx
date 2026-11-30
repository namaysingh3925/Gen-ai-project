import type { Metadata } from "next";
import { AuthForm } from "@/components/AuthForm";

export const metadata: Metadata = { title: "Sign up - MinRead" };

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
