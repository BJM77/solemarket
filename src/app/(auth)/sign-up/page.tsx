
'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import SignUpForm from '@/components/auth/SignUpForm';

export default function SignUpPage() {
  const router = useRouter();

  return (
    <div className="w-full max-w-md mx-auto px-4">
      <Card className="w-full max-w-md p-6 shadow-xl h-fit bg-card text-card-foreground">
        <CardHeader className="text-center items-center space-y-2">
          <Image
            src="/brand/benched-crest.webp"
            alt="Benched — Sneakers & Basketball Cards"
            width={939}
            height={818}
            priority
            className="w-44 sm:w-52 h-auto object-contain drop-shadow-md"
          />
          <CardTitle className="text-2xl font-bold font-headline">Create your account</CardTitle>
          <CardDescription>
            Join the Benched marketplace today.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SignUpForm />
        </CardContent>
      </Card>
    </div>
  );
}
