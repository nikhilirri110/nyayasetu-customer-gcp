"use client";
import React, { useState } from "react";
import Link from "next/link";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { dataHelpers } from "@/lib/pocketbase";
import { toast } from "sonner";

export default function RequestForm({ defaultEmail }: { defaultEmail?: string } = {}) {
  const [formState, setFormState] = useState({
    firstName: "",
    lastName: "",
    email: defaultEmail || "",
    company: "",
    country: "",
    jobTitle: "",
    orgType: "",
    legalTeamSize: "",
    hearAbout: "",
    phone: "",
    whatsapp: "",
  });
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleChange = (
    field: keyof typeof formState,
    value: string
  ) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    console.log("Request form submitted", formState);
    const request = {
      email: formState.email.toLowerCase().trim(),
      firstName: formState.firstName,
      lastName: formState.lastName,
      phone: formState.phone,
      country: formState.country,
      company: formState.company,
      jobTitle: formState.jobTitle,
      orgType: formState.orgType,
      legalTeamSize: parseInt(formState.legalTeamSize),
      hearAbout: formState.hearAbout,
      whatsapp: formState.whatsapp === "true",
    };

    const response = await dataHelpers.createRequest(request);
    console.log("Response", response);
    if (response.success) {
      toast.success("Request submitted successfully. We will get back to you soon.");
      setIsSubmitted(true);
    } else {
      toast.error("Failed to submit request. Please try again.");
    }
  };

  return (
    <div className="shadow-input mx-auto w-full rounded-none bg-background p-4 md:rounded-2xl md:p-8 border border-border">
      {!isSubmitted ? (
        <>
      <h2 className="text-xl font-bold text-foreground">
        Request Access
      </h2>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        {defaultEmail
          ? <>We couldn&apos;t find an approved LISA account for <span className="font-medium text-foreground">{defaultEmail}</span>. Fill out the form below and we&apos;ll reach out.</>
          : "Tell us a bit about you. Fields marked with * are required."}
      </p>

      <form className="my-8" onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <LabelInputContainer>
            <Label htmlFor="firstname">First Name *</Label>
            <Input
              id="firstname"
              placeholder="First Name"
              type="text"
              required
              value={formState.firstName}
              onChange={(e) => handleChange("firstName", e.target.value)}
            />
          </LabelInputContainer>
          <LabelInputContainer>
            <Label htmlFor="lastname">Last Name *</Label>
            <Input
              id="lastname"
              placeholder="Last Name"
              type="text"
              required
              value={formState.lastName}
              onChange={(e) => handleChange("lastName", e.target.value)}
            />
          </LabelInputContainer>

          <LabelInputContainer>
            <Label htmlFor="email">Email Address *</Label>
            <Input
              id="email"
              placeholder="Business Email Address"
              type="email"
              required
              value={formState.email}
              onChange={(e) => handleChange("email", e.target.value)}
            />
          </LabelInputContainer>
          <LabelInputContainer>
            <Label htmlFor="company">Company Name *</Label>
            <Input
              id="company"
              placeholder="Company Name"
              type="text"
              required
              value={formState.company}
              onChange={(e) => handleChange("company", e.target.value)}
            />
          </LabelInputContainer>

          <LabelInputContainer>
            <Label>Country *</Label>
            <Select
              value={formState.country}
              onValueChange={(v) => handleChange("country", v)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="us">United States</SelectItem>
                <SelectItem value="ca">Canada</SelectItem>
                <SelectItem value="uk">United Kingdom</SelectItem>
                <SelectItem value="in">India</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </LabelInputContainer>
          <LabelInputContainer>
            <Label htmlFor="jobtitle">Job Title *</Label>
            <Input
              id="jobtitle"
              placeholder="Job Title"
              type="text"
              required
              value={formState.jobTitle}
              onChange={(e) => handleChange("jobTitle", e.target.value)}
            />
          </LabelInputContainer>

          <LabelInputContainer>
            <Label>Organization Type *</Label>
            <Select
              value={formState.orgType}
              onValueChange={(v) => handleChange("orgType", v)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="law_firm">Law Firm</SelectItem>
                <SelectItem value="in_house">In-house Legal</SelectItem>
                <SelectItem value="consultancy">Consultancy</SelectItem>
                <SelectItem value="startup">Startup</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </LabelInputContainer>

          <LabelInputContainer>
            <Label htmlFor="teamsize">Legal Team Size *</Label>
            <Input
              id="teamsize"
              placeholder="0"
              type="number"
              min={0}
              required
              value={formState.legalTeamSize}
              onChange={(e) => handleChange("legalTeamSize", e.target.value)}
            />
          </LabelInputContainer>

          <LabelInputContainer>
            <Label htmlFor="phone">Phone Number *</Label>
            <Input
              id="phone"
              placeholder="Phone Number"
              type="tel"
              required
              value={formState.phone}
              onChange={(e) => handleChange("phone", e.target.value)}
            />
          </LabelInputContainer>

          <LabelInputContainer>
            <Label htmlFor="whatsapp">WhatsApp</Label>
            <div className="flex items-center gap-2 mt-2">
              <p className="text-sm text-muted-foreground">
                I have a WhatsApp for this number
              </p>
              <Switch
                id="whatsapp"
                checked={formState.whatsapp === "true"}
                onCheckedChange={(v) => handleChange("whatsapp", v ? "true" : "false")}
                className="ml-auto"
              />
            </div>
          </LabelInputContainer>

          <LabelInputContainer className="md:col-span-2">
            <Label htmlFor="hear">How did you hear about us? *</Label>
            <Textarea
              id="hear"
              placeholder="Tell us where you found us"
              rows={4}
              required
              value={formState.hearAbout}
              onChange={(e) => handleChange("hearAbout", e.target.value)}
            />
          </LabelInputContainer>
        </div>

        <p className="mt-4 text-xs text-muted-foreground">
          For details about how we collect, use, and protect your information, please
          see our <a className="underline" href="">Privacy Policy</a>.
        </p>

        <div className="mt-6">
          <Button type="submit" className="w-full h-12 text-base bg-primary text-white">
            Request Access
          </Button>
        </div>

        <div className="mt-6">
          <p className="text-xs text-muted-foreground">
            Already have an account? <a className="underline" href="/login">Login</a>
          </p>
        </div>
      </form>
        </>
      ) : (
        <div className="my-8 text-center">
          <h2 className="text-2xl font-semibold text-foreground">
            Request submitted successfully
          </h2>
          <p className="mt-2 text-muted-foreground">
            Thanks! We&apos;ll reach out soon. You can return to the homepage now.
          </p>
          <div className="mt-6">
            <Button asChild className="h-12 px-6 text-base">
              <Link href="/">Go to Home</Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

const LabelInputContainer = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => {
  return (
    <div className={cn("flex w-full flex-col space-y-2", className)}>
      {children}
    </div>
  );
};

function Textarea(
  props: React.ComponentProps<"textarea">
) {
  const { className, ...rest } = props;
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input w-full min-w-0 rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive md:text-sm",
        className
      )}
      {...rest}
    />
  );
}
