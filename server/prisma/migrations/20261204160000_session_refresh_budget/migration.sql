CREATE TABLE "SessionRefreshBudget" (
    "userId" INTEGER NOT NULL,
    "nextSlotAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "SessionRefreshBudget_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "SessionRefreshBudget" ADD CONSTRAINT "SessionRefreshBudget_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
